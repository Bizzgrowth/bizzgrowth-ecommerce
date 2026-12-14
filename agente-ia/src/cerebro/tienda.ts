/*
 * ─── Tienda: vender por el chat con el stock real ───────────────────────────────────────────────────────────────────
 *
 * Cuando el CRM tiene tienda (variantes por talla y color en `/api/interno/agente/tienda/estado`), el turno suma cuatro
 * herramientas y unas instrucciones de venta que mandan sobre las de agendar:
 *  · consultar_stock: existencias reales por talla y color, con precio y la guía de tallas del negocio;
 *  · crear_pedido: la orden en el CRM, la salida de inventario y el envío (Mercado Pago o contraentrega);
 *  · estado_pedido: estado, transportadora y guía de un pedido por su número;
 *  · confirmar_contraentrega: el «sí» del cliente a su pedido contraentrega (sin él, el CRM no deja despacharlo).
 * Sin agenda en el CRM (ningún profesional con horario), las herramientas de citas salen del turno.
 * El código solo ejecuta y comprueba la forma; lo que se vende y cuánto hay lo dice el CRM. Puro salvo las llamadas al CRM.
 */
import type { Herramienta } from '../llm/cliente';
import { frasesPlanas } from '../revisor/respaldo';

/** Lo que el CRM responde de la tienda. */
export interface EstadoTienda {
  activa: boolean;
  variantes: number;
  conAgenda: boolean;
}

/** Lo que el cerebro le pide al CRM para la tienda (`integraciones/crm.ts`). Opcional: sin ello no hay tienda. */
export interface CrmTienda {
  tiendaEstado?(): Promise<EstadoTienda>;
  tiendaStock?(consulta: { consulta?: string; talla?: string; color?: string }): Promise<unknown>;
  tiendaCrearPedido?(peticion: Record<string, unknown>): Promise<unknown>;
  tiendaPedido?(numero: number): Promise<unknown>;
  tiendaUltimoPedido?(persona: { tipo: string; id: string }): Promise<unknown>;
  tiendaConfirmarPedido?(numero: number): Promise<unknown>;
}

const funcion = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): Herramienta => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false } },
});

export const NOMBRES_HERRAMIENTAS_TIENDA = ['consultar_stock', 'cotizar_pedido', 'crear_pedido', 'estado_pedido', 'confirmar_contraentrega'] as const;

/** Las herramientas de citas, que salen del turno cuando la tienda no tiene agenda. */
export const HERRAMIENTAS_DE_AGENDA: ReadonlySet<string> = new Set(['ver_horarios', 'apartar_horario', 'liberar_horario', 'ver_mi_cita', 'confirmar_cita', 'consultar_profesionales', 'anotar_lista_espera']);

export const HERRAMIENTAS_TIENDA: readonly Herramienta[] = [
  funcion(
    'consultar_stock',
    'Stock REAL de la tienda por talla y color, con precio y la guía de tallas. Úsala antes de decir que hay, qué tallas o colores quedan, o el precio. Sin talla o color, trae todas las variantes del producto.',
    {
      consulta: { type: 'string', description: 'El producto o la categoría, con sus palabras (p. ej. «vestido de lino»).' },
      talla: { type: 'string', description: 'La talla, si la dijo (XS, S, M, L, XL o la numérica).' },
      color: { type: 'string', description: 'El color, si lo dijo.' },
    },
    ['consulta'],
  ),
  funcion(
    'cotizar_pedido',
    'Subtotal, envío y total del pedido calculados por el SISTEMA (precio de cada prenda y regla de envío por ciudad, con el envío gratis solo desde el umbral). Úsala para el resumen antes de crear_pedido; nunca calcules el envío tú.',
    {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: { sku: { type: 'string' }, producto: { type: 'string' }, talla: { type: 'string' }, color: { type: 'string' }, cantidad: { type: 'integer', minimum: 1 } },
          required: ['cantidad'],
          additionalProperties: false,
        },
      },
      ciudad: { type: 'string' },
    },
    ['items', 'ciudad'],
  ),
  funcion(
    'crear_pedido',
    'Crea el pedido en el CRM y descuenta el stock. Solo cuando ELLA ya eligió producto, talla, color y cantidad, el método de pago, y dio nombre de quien recibe, ciudad y dirección, y aceptó el resumen con el total.',
    {
      items: {
        type: 'array',
        description: 'Lo que compra. Usa el sku de consultar_stock.',
        items: {
          type: 'object',
          properties: { sku: { type: 'string' }, producto: { type: 'string' }, talla: { type: 'string' }, color: { type: 'string' }, cantidad: { type: 'integer', minimum: 1 } },
          required: ['cantidad'],
          additionalProperties: false,
        },
      },
      metodoPago: { type: 'string', enum: ['mercadopago', 'contraentrega'] },
      nombre: { type: 'string', description: 'Nombre completo de quien recibe.' },
      ciudad: { type: 'string' },
      direccion: { type: 'string', description: 'Dirección completa de entrega CON el barrio (p. ej. «Calle 10 # 43-25 apto 301, barrio El Poblado»).' },
      costoEnvioCop: { type: 'integer', description: 'Omítelo: el sistema calcula el envío con su regla (el de cotizar_pedido).' },
    },
    ['items', 'metodoPago', 'nombre', 'ciudad', 'direccion'],
  ),
  funcion(
    'estado_pedido',
    'Estado real de un pedido por su número (#1023): si está confirmado, despachado, la transportadora y la guía. Si no da el número, llámala sin número: trae el último pedido de quien escribe.',
    { numero: { type: 'integer', description: 'El número del pedido, sin #. Omítelo si no lo dio.' } },
  ),
  funcion(
    'confirmar_contraentrega',
    'Registra que ELLA confirmó su pedido contraentrega (dijo que sí al resumen, total y dirección). Sin esto no se despacha.',
    { numero: { type: 'integer' }, confirmaElla: { type: 'boolean', description: 'true solo si ella lo confirmó en su mensaje.' } },
    ['numero', 'confirmaElla'],
  ),
];

/**
 * Las instrucciones de venta (van como mensaje de sistema detrás del prefijo, así mandan sobre «llevar a agendar»). Con
 * agenda, las citas siguen disponibles solo si ella las pide. Pura.
 */
export function instruccionesTienda(conAgenda: boolean): string {
  return [
    'MODO TIENDA (manda sobre cualquier instrucción de llevar a agendar o de asesoría):',
    '- Este negocio vende productos por este chat. Tu objetivo es ayudarla a elegir y cerrar la compra, no agendar.',
    conAgenda
      ? '- No ofrezcas citas, asesorías ni horarios salvo que ELLA los pida.'
      : '- Aquí no hay citas ni asesorías ni horarios: nunca los ofrezcas ni pidas datos para agendar (documento, edad, día u hora).',
    '- Disponibilidad, tallas, colores y precios: SIEMPRE con consultar_stock (nunca de memoria). Si una talla o color no tiene disponibles, dilo y ofrece lo que sí hay.',
    '- Talla: si da su estatura, peso o medidas, recomiéndala con la guía de tallas (guiaTallas de consultar_stock o datos_negocio «guía de tallas»). Si no hay guía, pregunta qué talla usa normalmente.',
    '- Para el pedido pide solo: nombre de quien recibe, ciudad, dirección completa CON barrio y método de pago (Mercado Pago o contraentrega). Si la dirección no trae el barrio, pídeselo antes del resumen (la transportadora lo necesita). Antes de crear_pedido, llama cotizar_pedido y muéstrale UNA vez el resumen con lo que devuelva (productos, talla, color, cantidad, subtotal, envío y total) y espera su sí. El envío y el total SIEMPRE son los de cotizar_pedido o crear_pedido: nunca los calcules tú y nunca digas «envío gratis» si la herramienta no dio envío 0 (el envío gratis es solo desde el umbral del negocio). Con su sí («sí», «confirmo», «dale», «listo») llama crear_pedido EN ESE MISMO TURNO, sin volver a preguntar ni repetir el resumen: el total definitivo lo devuelve crear_pedido.',
    '- Solo di que el pedido quedó creado si crear_pedido devolvió ok con su número EN ESTE TURNO, y cítalo («pedido N.º 1030»). Si devolvió error o motivo, no lo afirmes: pide lo que falta o, si no se pudo, pasar_a_asesora (motivo otro) y dile que una asesora lo termina. Si ella ya confirmó el resumen, llama crear_pedido en ese mismo turno (aunque tenga pedidos anteriores: cada compra es un pedido nuevo).',
    '- Tras crear_pedido dile el número (#N) y sigue el siguientePaso que devuelve. Mercado Pago: si trae enlacePago, compártelo tal cual; si no, dile que el equipo le envía el enlace por este chat. Nunca inventes enlaces.',
    '- Contraentrega: pídele que confirme el pedido; con su sí explícito usa confirmar_contraentrega. Sin confirmar no se despacha.',
    '- Despacho y entrega: NUNCA digas un día concreto («sale mañana», «sale el lunes», «llega el jueves», «hoy mismo»). Di que sale en el siguiente despacho hábil y que la transportadora le avisa con la guía; el tiempo de entrega dalo como rango estimado de su ciudad (p. ej. «de 2 a 3 días hábiles»).',
    '- «¿Dónde está mi pedido?»: usa estado_pedido con el número; si no lo da, llámala sin número (trae el último pedido de quien escribe) y dile cuál es. Si no hay ninguno, pídele el número. Comparte estado, transportadora y guía tal como vienen; no prometas fechas.',
    '- Reclamos, cambios (también de talla), devoluciones, garantías o un pedido con problema: no los apruebes ni los niegues; pasar_a_asesora con motivo queja y un resumen (pedido, prenda, talla y qué pide) en ese mismo turno, sin hacerle más preguntas antes.',
  ].join('\n');
}

const json = (x: unknown) => JSON.stringify(x);

/** Marcas de las herramientas que respaldan decir que un pedido existe (creado en este turno o consultado). */
export const MARCAS_PEDIDO_REAL = ['tienda:pedido_creado', 'tienda:pedido_simulado', 'tienda:estado_pedido', 'tienda:ultimo_pedido', 'tienda:contraentrega_confirmada'];
const PEDIDO_HECHO =
  /\bpedido\b[^.!?\n]{0,50}\b(?:quedo|queda|esta|ya esta|fue|ha sido|quedaria)\s+(?:creado|registrado|hecho|listo|tomado|montado|generado|ingresado|creado y confirmado)\b|\b(?:cree|registre|tome|genere|monte|ingrese|hice)\s+(?:tu|el|su)\s+pedido\b|\bpedido\s+(?:n\.?\s*o\.?|numero|#)\s*\d+\s+(?:quedo|queda|esta|fue)\b/;
/** Dice que el envío de ESTE pedido es gratis (no la regla general «gratis desde $300.000»). Normalizado. Pura. */
export function diceEnvioGratis(texto: string): boolean {
  return frasesPlanas(texto).some((f) => /\benvio (?:es |sale |queda |va |te sale |seria )?(?:gratis|sin costo)\b|\bsin costo de envio\b|\benvio:? \$?0\b|\bcon envio gratis\b/.test(f) && !/\b(?:desde|a partir de|compras de|mas de|superiores? a|por encima de)\b/.test(f));
}

/** La respuesta afirma que el pedido ya quedó creado (no una pregunta). Normalizado. Pura. */
export function afirmaPedidoCreado(texto: string): boolean {
  return frasesPlanas(texto).some((f) => !/\?\s*\S{0,3}$|^¿/.test(f) && PEDIDO_HECHO.test(f));
}

/** El número de pedido que dio el modelo (1023, «#1023»). Pura. */
export function numeroPedido(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[#\s]/g, ''));
  return Number.isInteger(n) && n > 0 && n < 100_000_000 ? n : null;
}

/** Lo que hace falta del turno para ejecutar las herramientas de la tienda. */
export interface ContextoTienda {
  crm: CrmTienda;
  conversacionId: string;
  persona: { tipo: string; id: string } | null;
  simulado?: boolean;
  /** Para el revisor y la traza (sin valores personales). */
  marcas: string[];
  /** Los precios que la tienda publica en este turno (el cerebro los deja decir, como un precioDecible). */
  precios?: string[];
}

const pesos = (n: number) => `$${n.toLocaleString('es-CO')}`;

/** Añade `precio` («$169.900») a cada producto y deja esos precios como decibles del turno. */
function conPrecios(r: unknown, c: ContextoTienda): unknown {
  const o = r as { productos?: { precioCop?: unknown }[] };
  if (!o || !Array.isArray(o.productos)) return r;
  for (const p of o.productos) {
    const n = Number(p.precioCop);
    if (!Number.isFinite(n) || n <= 0) continue;
    (p as Record<string, unknown>)['precio'] = pesos(n);
    c.precios?.push(`${pesos(n)} COP`);
  }
  return r;
}

/** El mensaje del CRM en un error (422/404 con `mensaje`), para que el modelo se lo diga sin inventar. */
function motivoDelError(error: unknown): string {
  const e = error as { detalle?: unknown; message?: unknown; cuerpo?: unknown; respuesta?: unknown };
  for (const c of [e?.cuerpo, e?.respuesta, e?.detalle]) {
    if (c && typeof c === 'object' && typeof (c as { mensaje?: unknown }).mensaje === 'string') return (c as { mensaje: string }).mensaje.slice(0, 200);
  }
  const m = typeof e?.message === 'string' ? e.message : '';
  const dentro = /"mensaje"\s*:\s*"([^"]{1,200})"/.exec(m);
  return dentro ? dentro[1]! : 'El sistema de pedidos no respondió.';
}

/** La regla de envío del sistema (no la del modelo), de `.env`: `TIENDA_ENVIOS_COP` («medellin=12000;bogota=12000;otras=18000») y `TIENDA_ENVIO_GRATIS_DESDE_COP` (300000). Sin tabla, `null`. Pura. */
export interface ReglaEnvio {
  gratisDesdeCop: number | null;
  porCiudad: ReadonlyMap<string, number>;
  otras: number | null;
}
const planoCiudad = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
export function reglaEnvio(env: Record<string, string | undefined> = process.env): ReglaEnvio | null {
  const tabla = (env['TIENDA_ENVIOS_COP'] ?? '').trim();
  if (!tabla) return null;
  const porCiudad = new Map<string, number>();
  let otras: number | null = null;
  for (const par of tabla.split(';')) {
    const [k, v] = par.split('=');
    const n = Number(v);
    if (!k || !Number.isInteger(n) || n < 0) continue;
    const clave = planoCiudad(k);
    if (clave === 'otras') otras = n;
    else if (clave) porCiudad.set(clave, n);
  }
  const g = Number(env['TIENDA_ENVIO_GRATIS_DESDE_COP']);
  return { gratisDesdeCop: Number.isInteger(g) && g > 0 ? g : null, porCiudad, otras };
}
/** El envío en COP de un pedido: 0 desde el umbral; si no, el de su ciudad (u «otras»). `null` si no hay regla para ella. Pura. */
export function costoEnvioCop(regla: ReglaEnvio, ciudad: string, subtotalCop: number): number | null {
  if (regla.gratisDesdeCop !== null && subtotalCop >= regla.gratisDesdeCop) return 0;
  const c = planoCiudad(ciudad);
  for (const [k, v] of regla.porCiudad) if (c === k || c.split(' ').join(' ').includes(k)) return v;
  return regla.otras;
}
/** El subtotal del pedido con los precios del catálogo (consultar_stock por SKU). `null` si alguna prenda no se encuentra. */
async function subtotalDelPedido(items: unknown[], c: ContextoTienda): Promise<number | null> {
  if (!c.crm.tiendaStock) return null;
  let total = 0;
  for (const it of items) {
    const o = (it ?? {}) as Record<string, unknown>;
    const cantidad = Number.isInteger(o['cantidad']) && Number(o['cantidad']) > 0 ? Number(o['cantidad']) : 1;
    const sku = typeof o['sku'] === 'string' ? o['sku'].trim().toUpperCase() : '';
    const producto = typeof o['producto'] === 'string' ? o['producto'].trim() : '';
    if (!sku && !producto) return null;
    const r = (await c.crm.tiendaStock({ consulta: sku || producto })) as { productos?: { precioCop?: unknown; variantes?: { sku?: unknown }[] }[] };
    const productos = Array.isArray(r?.productos) ? r.productos : [];
    const p = sku ? productos.find((x) => (x.variantes ?? []).some((v) => String(v.sku ?? '').toUpperCase() === sku)) : productos[0];
    const precio = Number(p?.precioCop);
    if (!p || !Number.isFinite(precio) || precio <= 0) return null;
    total += precio * cantidad;
  }
  return total;
}

/** Ejecuta una herramienta de la tienda. `null` si el nombre no es de la tienda. */
export async function ejecutarTienda(nombre: string, a: Record<string, unknown>, c: ContextoTienda): Promise<string | null> {
  if (!(NOMBRES_HERRAMIENTAS_TIENDA as readonly string[]).includes(nombre)) return null;
  const texto = (k: string, max = 200) => (typeof a[k] === 'string' ? (a[k] as string).trim().slice(0, max) : '');
  try {
    switch (nombre) {
      case 'consultar_stock': {
        if (!c.crm.tiendaStock) return json({ error: 'la tienda no está disponible' });
        const consulta = texto('consulta', 120);
        if (!consulta) return json({ error: 'falta la consulta' });
        const r = await c.crm.tiendaStock({ consulta, ...(texto('talla') ? { talla: texto('talla', 20) } : {}), ...(texto('color') ? { color: texto('color', 40) } : {}) });
        c.marcas.push('tienda:stock');
        return json(conPrecios(r, c));
      }
      case 'cotizar_pedido': {
        const items = Array.isArray(a['items']) ? (a['items'] as unknown[]).slice(0, 10) : [];
        const ciudad = texto('ciudad', 80);
        if (!items.length || !ciudad) return json({ ok: false, motivo: 'faltan las prendas (sku de consultar_stock) o la ciudad' });
        const subtotal = await subtotalDelPedido(items, c);
        if (subtotal === null) return json({ ok: false, motivo: 'no encontré alguna prenda: usa el sku que devolvió consultar_stock' });
        const regla = reglaEnvio();
        const envio = regla ? costoEnvioCop(regla, ciudad, subtotal) : null;
        c.marcas.push('tienda:cotizado');
        c.precios?.push(`${pesos(subtotal)} COP`);
        if (envio === null) return json({ ok: true, subtotal: pesos(subtotal), envio: 'según la ciudad: una asesora lo confirma', total: null });
        if (envio > 0) c.marcas.push(`tienda:envio_cobrado=${envio}`);
        else c.marcas.push('tienda:envio_gratis_sistema');
        c.precios?.push(`${pesos(envio)} COP`, `${pesos(subtotal + envio)} COP`);
        return json({
          ok: true,
          subtotal: pesos(subtotal),
          envio: envio === 0 ? 'gratis' : pesos(envio),
          total: pesos(subtotal + envio),
          ...(envio > 0 && regla?.gratisDesdeCop ? { nota: `El envío gratis es solo desde ${pesos(regla.gratisDesdeCop)}; este pedido no llega: el envío se cobra.` } : {}),
        });
      }
      case 'crear_pedido': {
        if (!c.crm.tiendaCrearPedido) return json({ error: 'la tienda no está disponible' });
        const items = Array.isArray(a['items']) ? (a['items'] as unknown[]).slice(0, 10) : [];
        if (!items.length) return json({ ok: false, motivo: 'faltan los productos (usa el sku de consultar_stock)' });
        const direccion = texto('direccion', 300);
        const conBarrio =
          /\b(barrio|sector|urbanizaci[oó]n|conjunto|vereda|unidad|comuna|corregimiento)\b/i.test(direccion) ||
          direccion.split(/[,;]/).slice(1).some((t) => /[a-záéíóúñ]{3,}/i.test(t) && !/^\s*(apto|apartamento|ap|casa|torre|interior|int|piso|bloque|oficina|of|local)\b/i.test(t));
        if (direccion && !conBarrio) {
          c.marcas.push('tienda:falta_barrio');
          return json({ ok: false, motivo: 'falta el barrio en la dirección: pídeselo antes de crear el pedido (la transportadora lo necesita) y luego vuelve a llamar con «…, barrio X»' });
        }
        // El envío lo pone la regla del sistema, no el modelo (si hay regla y se pudo cotizar).
        const regla = reglaEnvio();
        const subtotal = regla ? await subtotalDelPedido(items, c) : null;
        const envioSistema = regla && subtotal !== null ? costoEnvioCop(regla, texto('ciudad', 80), subtotal) : null;
        if (envioSistema !== null && envioSistema > 0) c.marcas.push(`tienda:envio_cobrado=${envioSistema}`);
        if (envioSistema === 0) c.marcas.push('tienda:envio_gratis_sistema');
        const peticion = {
          conversacionId: c.conversacionId,
          persona: c.persona,
          items,
          metodoPago: texto('metodoPago', 20),
          nombre: texto('nombre', 120),
          ciudad: texto('ciudad', 80),
          direccion: texto('direccion', 300),
          ...(envioSistema !== null ? { costoEnvioCop: envioSistema } : Number.isInteger(a['costoEnvioCop']) ? { costoEnvioCop: a['costoEnvioCop'] } : {}),
        };
        if (c.simulado) {
          c.marcas.push('tienda:pedido_simulado');
          return json({ ok: true, simulado: true, numero: 0, nota: 'Modo prueba: el pedido no se creó de verdad.' });
        }
        const r = (await c.crm.tiendaCrearPedido(peticion)) as Record<string, unknown>;
        c.marcas.push('tienda:pedido_creado');
        if (Number.isInteger(Number(r['numero'])) && Number(r['numero']) > 0) c.marcas.push(`tienda:pedido_numero=${Number(r['numero'])}`);
        for (const k of ['subtotalCop', 'costoEnvioCop', 'totalCop']) if (Number(r[k]) > 0) c.precios?.push(`${pesos(Number(r[k]))} COP`);
        return json({ ok: true, ...r, ...(Number(r['totalCop']) > 0 ? { total: pesos(Number(r['totalCop'])) } : {}) });
      }
      case 'estado_pedido': {
        if (!c.crm.tiendaPedido) return json({ error: 'la tienda no está disponible' });
        const numero = numeroPedido(a['numero']);
        if (!numero) {
          if (!c.persona || !c.crm.tiendaUltimoPedido) return json({ ok: false, motivo: 'falta el número del pedido: pídeselo' });
          const u = (await c.crm.tiendaUltimoPedido(c.persona)) as Record<string, unknown>;
          c.marcas.push('tienda:ultimo_pedido');
          if (!u || u['encontrado'] !== true) return json({ encontrado: false, nota: 'No hay pedidos de este número de WhatsApp: pídele el número del pedido.' });
          if (Number(u['totalCop']) > 0) c.precios?.push(`${pesos(Number(u['totalCop']))} COP`);
          return json(u);
        }
        const r = (await c.crm.tiendaPedido(numero)) as Record<string, unknown>;
        c.marcas.push('tienda:estado_pedido');
        if (r && Number(r['totalCop']) > 0) c.precios?.push(`${pesos(Number(r['totalCop']))} COP`);
        if (r && r['encontrado'] === false) return json({ encontrado: false, numero, nota: 'No hay un pedido con ese número: pídele que lo revise; si insiste, pasar_a_asesora.' });
        return json(r);
      }
      case 'confirmar_contraentrega': {
        if (!c.crm.tiendaConfirmarPedido) return json({ error: 'la tienda no está disponible' });
        const numero = numeroPedido(a['numero']);
        if (!numero) return json({ ok: false, motivo: 'falta el número del pedido' });
        if (a['confirmaElla'] !== true) return json({ ok: false, motivo: 'solo con su confirmación explícita' });
        if (c.simulado) return json({ ok: true, simulado: true, numero });
        const r = await c.crm.tiendaConfirmarPedido(numero);
        c.marcas.push('tienda:contraentrega_confirmada');
        return json({ ok: true, ...(r as Record<string, unknown>) });
      }
    }
  } catch (error) {
    c.marcas.push(`tienda:error_${nombre}`);
    return json({ ok: false, motivo: motivoDelError(error), nota: 'Díselo con tus palabras; no inventes stock ni números de pedido.' });
  }
  return null;
}

/**
 * Con tienda, el total que suma el modelo (precio × cantidad + envío) no está escrito en ninguna fuente: vale si es la
 * suma de hasta 4 cifras publicadas en el turno (con repetición). Pura.
 */
export function esSumaDePublicadas(valor: number, publicadas: readonly number[]): boolean {
  const base = [...new Set(publicadas.filter((v) => Number.isFinite(v) && v > 0))].slice(0, 40);
  let alcanzables = new Set<number>([0]);
  for (let paso = 0; paso < 4; paso++) {
    const siguientes = new Set<number>(alcanzables);
    for (const a of alcanzables) for (const b of base) if (a + b <= valor) siguientes.add(a + b);
    if (siguientes.has(valor)) return true;
    alcanzables = siguientes;
  }
  return false;
}
