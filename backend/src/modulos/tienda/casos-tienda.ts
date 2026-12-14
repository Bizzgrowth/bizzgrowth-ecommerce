import { randomUUID } from 'crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Auditor } from '../../nucleo/auditor';
import { BaseDatos } from '../../nucleo/base-datos';
import { Cifrador, SelladorBusqueda } from '../../nucleo/cifrador';
import type { Contexto } from '../../nucleo/contexto';
import { ErrorConflicto, ErrorNoEncontrado, ErrorReglaNegocio, ErrorValidacion, esViolacionUnica } from '../../nucleo/errores-http';
import { ZONA_HORARIA } from '../../nucleo/zona';
import { identidadDeContacto } from '../crm/telefono-normalizado';
import { exigirCuenta } from '../exigir';
import { PagosMercadoPago } from '../mercadopago/pagos-mercadopago';

/*
 * ─── Módulo «Tienda» ──────────────────────────────────────────────────────────────────────────────────────────────
 *
 * Venta por chat de productos con talla y color, sobre lo que el CRM ya tiene:
 *  · el producto que se vende es un servicio del catálogo (nombre, categoría, precio en COP);
 *  · cada talla y color es un producto de inventario (sus existencias salen de los movimientos y su mínimo da la alarma
 *    `bajoMinimo`); `tienda_variantes` los une;
 *  · cada pedido es una orden emitida (ordenes_servicio + items_orden) con su envío (`tienda_envios`), y su salida de
 *    inventario (motivo «cliente», referencia «Pedido #N»).
 * La regla de la contraentrega: sin confirmar (por el cliente en el chat o por el equipo) no hay guía ni despacho.
 */

export const METODOS_PAGO = ['mercadopago', 'contraentrega'] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];
export const ESTADOS_ENVIO = ['por_confirmar', 'confirmado', 'preparando', 'despachado', 'en_transito', 'entregado', 'devuelto', 'cancelado'] as const;
export type EstadoEnvio = (typeof ESTADOS_ENVIO)[number];
/** Los estados que solo se alcanzan con el pedido confirmado (la contraentrega, por el cliente o el equipo). */
const ESTADOS_TRAS_CONFIRMAR: ReadonlySet<EstadoEnvio> = new Set(['preparando', 'despachado', 'en_transito', 'entregado', 'devuelto']);
const MAX_ITEMS_PEDIDO = 10;
const MAX_UNIDADES_ITEM = 20;

/** Las existencias por producto de la cuenta `$1` (lo que entra a una bodega suma, lo que sale resta). */
const EXISTENCIAS_POR_PRODUCTO = `
  SELECT producto_id, sum(n)::int AS cantidad FROM (
    SELECT producto_id, cantidad AS n FROM inventario_movimientos WHERE cuenta_id = $1 AND bodega_destino_id IS NOT NULL
    UNION ALL
    SELECT producto_id, -cantidad FROM inventario_movimientos WHERE cuenta_id = $1 AND bodega_origen_id IS NOT NULL
  ) m GROUP BY producto_id`;

const SELECT_VARIANTES = `
  WITH e AS (${EXISTENCIAS_POR_PRODUCTO})
  SELECT v.id, v.servicio_id, s.nombre AS servicio, s.categoria, s.precio_referencia_cop, s.descripcion_publica, s.activo AS servicio_activo,
         v.producto_id, p.nombre AS producto, p.stock_minimo, p.activo AS producto_activo,
         v.talla, v.color, v.sku, v.foto_url, v.activo, v.creado_en,
         coalesce(e.cantidad, 0)::int AS existencias
    FROM tienda_variantes v
    JOIN servicios s ON s.id = v.servicio_id
    JOIN inventario_productos p ON p.id = v.producto_id
    LEFT JOIN e ON e.producto_id = v.producto_id
   WHERE v.cuenta_id = $1`;

interface FilaVariante {
  id: string;
  servicio_id: string;
  servicio: string;
  categoria: string;
  precio_referencia_cop: number;
  descripcion_publica: string;
  servicio_activo: boolean;
  producto_id: string;
  producto: string;
  stock_minimo: number;
  producto_activo: boolean;
  talla: string;
  color: string;
  sku: string;
  foto_url: string | null;
  activo: boolean;
  creado_en: Date;
  existencias: number;
}

export interface VarianteVista {
  id: string;
  servicioId: string;
  servicio: string;
  categoria: string;
  precioCop: number;
  productoId: string;
  producto: string;
  talla: string;
  color: string;
  sku: string;
  fotoUrl: string | null;
  activo: boolean;
  existencias: number;
  stockMinimo: number;
  bajoMinimo: boolean;
}

function aVariante(f: FilaVariante): VarianteVista {
  const existencias = Number(f.existencias ?? 0);
  return {
    id: f.id,
    servicioId: f.servicio_id,
    servicio: f.servicio,
    categoria: f.categoria,
    precioCop: f.precio_referencia_cop,
    productoId: f.producto_id,
    producto: f.producto,
    talla: f.talla,
    color: f.color,
    sku: f.sku,
    fotoUrl: f.foto_url,
    activo: f.activo,
    existencias,
    stockMinimo: f.stock_minimo,
    bajoMinimo: f.producto_activo && f.stock_minimo > 0 && existencias < f.stock_minimo,
  };
}

/** Sin tildes, en minúsculas y con un solo espacio: para comparar lo que escribe el cliente con el catálogo. Pura. */
export function plano(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** ¿El nombre del producto encaja con la consulta? Todas las palabras útiles de la consulta están en el nombre o la categoría. Pura. */
export function encajaConsulta(consulta: string, ...textos: string[]): boolean {
  const palabras = plano(consulta)
    .split(' ')
    .filter(p => p.length > 2 && !['de', 'del', 'la', 'el', 'los', 'las', 'una', 'uno', 'con', 'para', 'por'].includes(p));
  if (!palabras.length) return true;
  const destino = plano(textos.join(' '));
  return palabras.every(p => destino.includes(p) || (p.endsWith('s') && destino.includes(p.slice(0, -1))));
}

const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const esUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const FECHA = new Intl.DateTimeFormat('es-CO', { timeZone: ZONA_HORARIA, dateStyle: 'long', timeStyle: 'short' });

/** Un renglón del pedido que llega del chat. */
interface ItemPedido {
  sku: string | null;
  producto: string | null;
  talla: string | null;
  color: string | null;
  cantidad: number;
}

interface FilaEnvio {
  orden_id: string;
  numero: number;
  estado_orden: string;
  cliente_id: string;
  nombres_cifrado: string;
  primer_apellido_cifrado: string;
  metodo_pago: MetodoPago;
  estado: EstadoEnvio;
  transportadora: string | null;
  guia: string | null;
  ciudad: string | null;
  direccion_cifrado: string | null;
  costo_envio_cop: number;
  origen: string;
  confirmado_en: Date | null;
  confirmado_por: string | null;
  despachado_en: Date | null;
  entregado_en: Date | null;
  conversacion_id: string | null;
  creado_en: Date;
  actualizado_en: Date;
  subtotal: number;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

@Injectable()
export class CasosTienda {
  private readonly log = new Logger('Tienda');

  constructor(
    @Inject(BaseDatos) private readonly db: BaseDatos,
    @Inject(Auditor) private readonly auditor: Pick<Auditor, 'registrar'>,
    @Inject(Cifrador) private readonly cifrador: Cifrador,
    @Inject(SelladorBusqueda) private readonly sellador: SelladorBusqueda,
    @Inject(PagosMercadoPago) private readonly pagos: PagosMercadoPago,
  ) {}

  //*********************************************************//
  //****  Panel: variantes                                 ****//
  //*********************************************************//

  async listarVariantes(contexto: Contexto, filtros: { servicioId?: unknown } = {}): Promise<VarianteVista[]> {
    const cuentaId = exigirCuenta(contexto);
    const servicio = esUuid(filtros.servicioId) ? filtros.servicioId : null;
    const r = await this.db.query<FilaVariante>(
      `${SELECT_VARIANTES} AND ($2::uuid IS NULL OR v.servicio_id = $2) ORDER BY lower(s.nombre), lower(v.color), v.talla`,
      [cuentaId, servicio],
    );
    return r.rows.map(aVariante);
  }

  async crearVariante(contexto: Contexto, cuerpo: unknown): Promise<VarianteVista> {
    const cuentaId = exigirCuenta(contexto);
    const c = objeto(cuerpo);
    const servicioId = c['servicioId'];
    const productoId = c['productoId'];
    const talla = texto(c['talla'], 20);
    const color = texto(c['color'], 40);
    const sku = texto(c['sku'], 60)?.toUpperCase() ?? null;
    const fotoUrl = texto(c['fotoUrl'], 500);
    const faltan = [
      ...(esUuid(servicioId) ? [] : [{ campo: 'servicioId', mensaje: 'Elige el producto del catálogo.' }]),
      ...(esUuid(productoId) ? [] : [{ campo: 'productoId', mensaje: 'Elige el producto de inventario.' }]),
      ...(talla ? [] : [{ campo: 'talla', mensaje: 'Escribe la talla.' }]),
      ...(color ? [] : [{ campo: 'color', mensaje: 'Escribe el color.' }]),
      ...(sku ? [] : [{ campo: 'sku', mensaje: 'Escribe el SKU.' }]),
    ];
    if (faltan.length) throw new ErrorValidacion('Revisa la variante.', faltan);
    const s = await this.db.query(`SELECT id FROM servicios WHERE id = $1 AND cuenta_id = $2`, [servicioId, cuentaId]);
    if (!s.rows[0]) throw new ErrorNoEncontrado('No encontramos ese producto del catálogo.');
    const p = await this.db.query(`SELECT id FROM inventario_productos WHERE id = $1 AND cuenta_id = $2`, [productoId, cuentaId]);
    if (!p.rows[0]) throw new ErrorNoEncontrado('No encontramos ese producto de inventario.');
    const id = randomUUID();
    try {
      await this.db.query(
        `INSERT INTO tienda_variantes (id, cuenta_id, servicio_id, producto_id, talla, color, sku, foto_url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, cuentaId, servicioId, productoId, talla, color, sku, fotoUrl],
      );
    } catch (error) {
      if (esViolacionUnica(error)) throw new ErrorConflicto('Ya hay una variante con ese SKU o con ese producto de inventario.');
      throw error;
    }
    await this.auditar(cuentaId, contexto.actor.id, contexto.solicitudId, 'tienda_variante_creada', 'tienda_variante', id, { sku, talla, color });
    const r = await this.db.query<FilaVariante>(`${SELECT_VARIANTES} AND v.id = $2`, [cuentaId, id]);
    return aVariante(r.rows[0]!);
  }

  //*********************************************************//
  //****  Panel: envíos                                    ****//
  //*********************************************************//

  /** Mercado Pago: el envío pasa a «confirmado» cuando el pago de la orden quedó validado por una persona. */
  private async confirmarPagados(cuentaId: string): Promise<void> {
    await this.db.query(
      `UPDATE tienda_envios e SET estado = 'confirmado', confirmado_en = now(), confirmado_por = 'pago', actualizado_en = now()
        WHERE e.cuenta_id = $1 AND e.metodo_pago = 'mercadopago' AND e.estado = 'por_confirmar'
          AND EXISTS (SELECT 1 FROM pagos p WHERE p.orden_id = e.orden_id AND p.estado = 'validado_humano')`,
      [cuentaId],
    );
  }

  private async filasEnvio(cuentaId: string, filtro: { estado?: string | null; ordenId?: string; numero?: number }): Promise<FilaEnvio[]> {
    const r = await this.db.query<FilaEnvio>(
      `SELECT e.*, o.numero, o.estado AS estado_orden, o.cliente_id, c.nombres_cifrado, c.primer_apellido_cifrado,
              coalesce((SELECT sum(i.cantidad * coalesce(i.precio_unitario_cop, 0)) FROM items_orden i WHERE i.orden_id = o.id), 0)::int AS subtotal
         FROM tienda_envios e
         JOIN ordenes_servicio o ON o.id = e.orden_id
         JOIN clientes c ON c.id = o.cliente_id
        WHERE e.cuenta_id = $1
          AND ($2::text IS NULL OR e.estado = $2)
          AND ($3::uuid IS NULL OR e.orden_id = $3)
          AND ($4::int IS NULL OR o.numero = $4)
        ORDER BY o.numero DESC
        LIMIT 500`,
      [cuentaId, filtro.estado ?? null, filtro.ordenId ?? null, filtro.numero ?? null],
    );
    return r.rows;
  }

  private async itemsDe(ordenIds: string[]): Promise<Map<string, { descripcion: string; cantidad: number; precioUnitarioCop: number | null }[]>> {
    const mapa = new Map<string, { descripcion: string; cantidad: number; precioUnitarioCop: number | null }[]>();
    if (!ordenIds.length) return mapa;
    const r = await this.db.query<{ orden_id: string; descripcion: string; cantidad: number; precio_unitario_cop: number | null }>(
      `SELECT orden_id, descripcion, cantidad, precio_unitario_cop FROM items_orden WHERE orden_id = ANY($1::uuid[]) ORDER BY creado_en`,
      [ordenIds],
    );
    for (const f of r.rows) {
      const lista = mapa.get(f.orden_id) ?? [];
      lista.push({ descripcion: f.descripcion, cantidad: f.cantidad, precioUnitarioCop: f.precio_unitario_cop });
      mapa.set(f.orden_id, lista);
    }
    return mapa;
  }

  private vistaEnvio(f: FilaEnvio, items: { descripcion: string; cantidad: number; precioUnitarioCop: number | null }[]) {
    return {
      ordenId: f.orden_id,
      numero: f.numero,
      estadoOrden: f.estado_orden,
      clienteId: f.cliente_id,
      cliente: `${this.cifrador.descifrar(f.nombres_cifrado)} ${this.cifrador.descifrar(f.primer_apellido_cifrado)}`.trim(),
      subtotalCop: f.subtotal,
      costoEnvioCop: f.costo_envio_cop,
      totalCop: f.subtotal + f.costo_envio_cop,
      items,
      envio: {
        metodoPago: f.metodo_pago,
        estado: f.estado,
        transportadora: f.transportadora,
        guia: f.guia,
        ciudad: f.ciudad,
        direccion: this.cifrador.abrir(f.direccion_cifrado),
        origen: f.origen,
        confirmadoEn: iso(f.confirmado_en),
        confirmadoPor: f.confirmado_por,
        despachadoEn: iso(f.despachado_en),
        entregadoEn: iso(f.entregado_en),
        conversacionId: f.conversacion_id,
        creadoEn: iso(f.creado_en),
        actualizadoEn: iso(f.actualizado_en),
      },
    };
  }

  async listarEnvios(contexto: Contexto, estado?: unknown) {
    const cuentaId = exigirCuenta(contexto);
    const filtro = typeof estado === 'string' && estado ? estado : null;
    if (filtro && !(ESTADOS_ENVIO as readonly string[]).includes(filtro)) {
      throw new ErrorValidacion('Estado inválido.', [{ campo: 'estado', mensaje: `Uno de: ${ESTADOS_ENVIO.join(', ')}.` }]);
    }
    await this.confirmarPagados(cuentaId);
    const filas = await this.filasEnvio(cuentaId, { estado: filtro });
    const items = await this.itemsDe(filas.map(f => f.orden_id));
    return filas.map(f => this.vistaEnvio(f, items.get(f.orden_id) ?? []));
  }

  private async envio(cuentaId: string, ordenId: string) {
    const filas = await this.filasEnvio(cuentaId, { ordenId });
    if (!filas[0]) throw new ErrorNoEncontrado('Ese pedido no tiene envío.');
    const items = await this.itemsDe([ordenId]);
    return this.vistaEnvio(filas[0], items.get(ordenId) ?? []);
  }

  /** El envío de una orden que ya existe (pedidos del panel o datos históricos). */
  async crearEnvio(contexto: Contexto, cuerpo: unknown) {
    const cuentaId = exigirCuenta(contexto);
    const c = objeto(cuerpo);
    const ordenId = c['ordenId'];
    const metodoPago = c['metodoPago'];
    const estado = (c['estado'] ?? 'por_confirmar') as unknown;
    const costo = c['costoEnvioCop'] === undefined || c['costoEnvioCop'] === null ? 0 : Number(c['costoEnvioCop']);
    const faltan = [
      ...(esUuid(ordenId) ? [] : [{ campo: 'ordenId', mensaje: 'Elige la orden.' }]),
      ...((METODOS_PAGO as readonly unknown[]).includes(metodoPago) ? [] : [{ campo: 'metodoPago', mensaje: 'mercadopago o contraentrega.' }]),
      ...((ESTADOS_ENVIO as readonly unknown[]).includes(estado) ? [] : [{ campo: 'estado', mensaje: `Uno de: ${ESTADOS_ENVIO.join(', ')}.` }]),
      ...(Number.isInteger(costo) && costo >= 0 ? [] : [{ campo: 'costoEnvioCop', mensaje: 'Un entero desde 0.' }]),
    ];
    if (faltan.length) throw new ErrorValidacion('Revisa el envío.', faltan);
    const orden = await this.db.query(`SELECT id FROM ordenes_servicio WHERE id = $1 AND cuenta_id = $2`, [ordenId, cuentaId]);
    if (!orden.rows[0]) throw new ErrorNoEncontrado('No encontramos esa orden.');
    const est = estado as EstadoEnvio;
    // Un envío que se registra ya más allá de «por confirmar» se da por confirmado por quien lo registra.
    const confirmado = est !== 'por_confirmar' && est !== 'cancelado';
    const guia = texto(c['guia'], 60);
    if (metodoPago === 'contraentrega' && !confirmado && guia) {
      throw new ErrorReglaNegocio('Una contraentrega sin confirmar no lleva guía: confírmala primero.', [{ campo: 'guia', mensaje: 'Sin confirmar.' }]);
    }
    const direccion = texto(c['direccion'], 300);
    try {
      await this.db.query(
        `INSERT INTO tienda_envios (orden_id, cuenta_id, metodo_pago, estado, transportadora, guia, ciudad, direccion_cifrado, costo_envio_cop, origen,
                                    confirmado_en, confirmado_por, despachado_en, entregado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'panel',
                 CASE WHEN $10 THEN now() END, CASE WHEN $10 THEN $11 END,
                 CASE WHEN $4 IN ('despachado','en_transito','entregado','devuelto') THEN now() END,
                 CASE WHEN $4 = 'entregado' THEN now() END)`,
        [ordenId, cuentaId, metodoPago, est, texto(c['transportadora'], 60), guia, texto(c['ciudad'], 80), direccion ? this.cifrador.cifrar(direccion) : null, costo, confirmado, contexto.actor.id],
      );
    } catch (error) {
      if (esViolacionUnica(error)) throw new ErrorConflicto('Esa orden ya tiene envío.');
      throw error;
    }
    await this.auditar(cuentaId, contexto.actor.id, contexto.solicitudId, 'tienda_envio_creado', 'tienda_envio', ordenId as string, { metodoPago, estado: est });
    return this.envio(cuentaId, ordenId as string);
  }

  /** Cambia estado, transportadora o guía. La contraentrega sin confirmar no pasa a preparar ni a despachar, ni lleva guía. */
  async actualizarEnvio(contexto: Contexto, ordenId: string, cuerpo: unknown) {
    const cuentaId = exigirCuenta(contexto);
    if (!esUuid(ordenId)) throw new ErrorNoEncontrado('Ese pedido no tiene envío.');
    const c = objeto(cuerpo);
    const actual = await this.db.query<{ metodo_pago: MetodoPago; estado: EstadoEnvio; confirmado_en: Date | null; guia: string | null }>(
      `SELECT metodo_pago, estado, confirmado_en, guia FROM tienda_envios WHERE orden_id = $1 AND cuenta_id = $2`,
      [ordenId, cuentaId],
    );
    const e = actual.rows[0];
    if (!e) throw new ErrorNoEncontrado('Ese pedido no tiene envío.');
    const estado = c['estado'] === undefined ? null : c['estado'];
    if (estado !== null && !(ESTADOS_ENVIO as readonly unknown[]).includes(estado)) {
      throw new ErrorValidacion('Estado inválido.', [{ campo: 'estado', mensaje: `Uno de: ${ESTADOS_ENVIO.join(', ')}.` }]);
    }
    const nuevo = (estado ?? e.estado) as EstadoEnvio;
    const guia = c['guia'] === undefined ? e.guia : texto(c['guia'], 60);
    const confirmadoPorEstado = nuevo === 'confirmado' && !e.confirmado_en;
    if (e.metodo_pago === 'contraentrega' && !e.confirmado_en && !confirmadoPorEstado) {
      if (ESTADOS_TRAS_CONFIRMAR.has(nuevo)) {
        throw new ErrorReglaNegocio('Es contraentrega y el cliente todavía no la confirma: confírmala antes de preparar o despachar el pedido.', [{ campo: 'estado', mensaje: 'Falta confirmar la contraentrega.' }]);
      }
      if (guia) throw new ErrorReglaNegocio('Es contraentrega y el cliente todavía no la confirma: la guía se registra después de confirmar.', [{ campo: 'guia', mensaje: 'Falta confirmar la contraentrega.' }]);
    }
    if (e.metodo_pago === 'mercadopago' && !e.confirmado_en && ESTADOS_TRAS_CONFIRMAR.has(nuevo)) {
      throw new ErrorReglaNegocio('El pago con Mercado Pago todavía no está confirmado: confírmalo antes de preparar o despachar el pedido.', [{ campo: 'estado', mensaje: 'Falta confirmar el pago.' }]);
    }
    await this.db.query(
      `UPDATE tienda_envios SET
         estado = $3,
         transportadora = CASE WHEN $4 THEN $5 ELSE transportadora END,
         guia = $6,
         confirmado_en = CASE WHEN $7 THEN now() ELSE confirmado_en END,
         confirmado_por = CASE WHEN $7 THEN $8 ELSE confirmado_por END,
         despachado_en = CASE WHEN $3 IN ('despachado','en_transito') AND despachado_en IS NULL THEN now() ELSE despachado_en END,
         entregado_en = CASE WHEN $3 = 'entregado' AND entregado_en IS NULL THEN now() ELSE entregado_en END,
         actualizado_en = now()
       WHERE orden_id = $1 AND cuenta_id = $2`,
      [ordenId, cuentaId, nuevo, c['transportadora'] !== undefined, texto(c['transportadora'], 60), guia, confirmadoPorEstado, contexto.actor.id],
    );
    await this.auditar(cuentaId, contexto.actor.id, contexto.solicitudId, 'tienda_envio_actualizado', 'tienda_envio', ordenId, { antes: e.estado, estado: nuevo, conGuia: !!guia });
    return this.envio(cuentaId, ordenId);
  }

  /** El equipo confirma el pedido (la contraentrega, tras llamar o escribir al cliente; o un pago verificado a mano). */
  async confirmarEnvio(contexto: Contexto, ordenId: string) {
    const cuentaId = exigirCuenta(contexto);
    if (!esUuid(ordenId)) throw new ErrorNoEncontrado('Ese pedido no tiene envío.');
    await this.confirmar(cuentaId, ordenId, contexto.actor.id);
    await this.auditar(cuentaId, contexto.actor.id, contexto.solicitudId, 'tienda_envio_confirmado', 'tienda_envio', ordenId, { por: 'equipo' });
    return this.envio(cuentaId, ordenId);
  }

  private async confirmar(cuentaId: string, ordenId: string, por: string): Promise<'confirmado' | 'ya_confirmado'> {
    const r = await this.db.query<{ estado: EstadoEnvio; confirmado_en: Date | null }>(
      `SELECT estado, confirmado_en FROM tienda_envios WHERE orden_id = $1 AND cuenta_id = $2`,
      [ordenId, cuentaId],
    );
    const e = r.rows[0];
    if (!e) throw new ErrorNoEncontrado('Ese pedido no tiene envío.');
    if (e.estado === 'cancelado') throw new ErrorReglaNegocio('El pedido está cancelado.');
    if (e.confirmado_en) return 'ya_confirmado';
    await this.db.query(
      `UPDATE tienda_envios SET estado = 'confirmado', confirmado_en = now(), confirmado_por = $3, actualizado_en = now()
        WHERE orden_id = $1 AND cuenta_id = $2 AND confirmado_en IS NULL`,
      [ordenId, cuentaId, por],
    );
    return 'confirmado';
  }

  //*********************************************************//
  //****  Agente (API interna)                             ****//
  //*********************************************************//

  private cuentaCache: { id: string; expira: number } | null = null;

  /** La única cuenta activa (como el resto de la API interna). */
  private async cuentaActiva(): Promise<string> {
    const ahora = Date.now();
    if (this.cuentaCache && ahora < this.cuentaCache.expira) return this.cuentaCache.id;
    const fila = await this.db.query<{ id: string }>(`SELECT id FROM cuentas WHERE estado = 'activa' ORDER BY creado_en LIMIT 1`);
    const id = fila.rows[0]?.id;
    if (!id) throw new ErrorNoEncontrado('No hay una cuenta activa.');
    this.cuentaCache = { id, expira: ahora + 60_000 };
    return id;
  }

  /** ¿Hay tienda (variantes activas)? ¿Y agenda (algún profesional activo con horario)? El agente decide sus herramientas con esto. */
  async estadoInterno(): Promise<{ activa: boolean; variantes: number; conAgenda: boolean }> {
    const cuentaId = await this.cuentaActiva();
    const v = await this.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM tienda_variantes WHERE cuenta_id = $1 AND activo`, [cuentaId]);
    const a = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM disponibilidad d JOIN profesionales p ON p.id = d.profesional_id WHERE d.cuenta_id = $1 AND p.activo`,
      [cuentaId],
    );
    const variantes = v.rows[0]?.n ?? 0;
    return { activa: variantes > 0, variantes, conAgenda: (a.rows[0]?.n ?? 0) > 0 };
  }

  /** La guía de tallas publicada en el conocimiento del negocio (temas que hablan de tallas), si la hay. */
  private async guiaTallas(cuentaId: string): Promise<string | null> {
    const r = await this.db.query<{ tema: string; valor: string }>(
      `SELECT tema, valor FROM negocio_temas_agente
        WHERE cuenta_id = $1 AND activo AND visible_agente AND NOT por_confirmar
          AND (lower(tema) LIKE '%talla%' OR lower(palabras_clave::text) LIKE '%talla%')
        ORDER BY orden, tema LIMIT 2`,
      [cuentaId],
    ).catch(() => ({ rows: [] as { tema: string; valor: string }[] }));
    if (!r.rows.length) return null;
    return r.rows.map(f => `${f.tema}: ${f.valor}`).join('\n').slice(0, 1200);
  }

  /** Stock real por talla y color de lo que busca el cliente, con precio y la guía de tallas. */
  async stockInterno(consulta: unknown, talla: unknown, color: unknown) {
    const cuentaId = await this.cuentaActiva();
    const q = texto(consulta, 120) ?? '';
    const t = texto(talla, 20);
    const co = texto(color, 40);
    const r = await this.db.query<FilaVariante>(`${SELECT_VARIANTES} AND v.activo AND s.activo AND p.activo ORDER BY lower(s.nombre), lower(v.color), v.talla`, [cuentaId]);
    const filas = r.rows.filter(
      f =>
        (!q || encajaConsulta(q, f.servicio, f.categoria, f.color) || plano(f.sku) === plano(q)) &&
        (!t || plano(f.talla) === plano(t)) &&
        (!co || plano(f.color).includes(plano(co)) || plano(co).includes(plano(f.color))),
    );
    const porServicio = new Map<string, { producto: string; categoria: string; precioCop: number; descripcion: string; variantes: { sku: string; talla: string; color: string; disponibles: number; fotoUrl: string | null }[] }>();
    for (const f of filas.slice(0, 120)) {
      const p = porServicio.get(f.servicio_id) ?? { producto: f.servicio, categoria: f.categoria, precioCop: f.precio_referencia_cop, descripcion: f.descripcion_publica.slice(0, 300), variantes: [] };
      p.variantes.push({ sku: f.sku, talla: f.talla, color: f.color, disponibles: Math.max(0, f.existencias), fotoUrl: f.foto_url });
      porServicio.set(f.servicio_id, p);
    }
    const productos = [...porServicio.values()].slice(0, 8);
    return {
      consulta: q || null,
      talla: t,
      color: co,
      encontrados: productos.length,
      productos,
      guiaTallas: await this.guiaTallas(cuentaId),
      ...(productos.length ? {} : { categorias: [...new Set(r.rows.map(f => f.categoria))].slice(0, 20) }),
    };
  }

  private leerItems(crudo: unknown): ItemPedido[] {
    if (!Array.isArray(crudo) || crudo.length === 0 || crudo.length > MAX_ITEMS_PEDIDO) {
      throw new ErrorValidacion('Revisa los productos del pedido.', [{ campo: 'items', mensaje: `Entre 1 y ${MAX_ITEMS_PEDIDO}.` }]);
    }
    return crudo.map((x, i) => {
      const o = objeto(x);
      const cantidad = o['cantidad'] === undefined ? 1 : Number(o['cantidad']);
      const item: ItemPedido = { sku: texto(o['sku'], 60), producto: texto(o['producto'] ?? o['servicio'], 120), talla: texto(o['talla'], 20), color: texto(o['color'], 40), cantidad };
      if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_UNIDADES_ITEM) {
        throw new ErrorValidacion('Revisa la cantidad.', [{ campo: `items.${i}.cantidad`, mensaje: `Entre 1 y ${MAX_UNIDADES_ITEM}.` }]);
      }
      if (!item.sku && !(item.producto && item.talla && item.color)) {
        throw new ErrorValidacion('Cada producto va con su SKU o con producto, talla y color.', [{ campo: `items.${i}`, mensaje: 'Falta el SKU o producto, talla y color.' }]);
      }
      return item;
    });
  }

  /** La variante de un renglón: por SKU, o por producto + talla + color. */
  private variantePara(item: ItemPedido, variantes: FilaVariante[]): FilaVariante {
    if (item.sku) {
      const v = variantes.find(f => f.sku.toUpperCase() === item.sku!.toUpperCase());
      if (v) return v;
    }
    const candidatas = variantes.filter(
      f => item.producto && encajaConsulta(item.producto, f.servicio) && item.talla && plano(f.talla) === plano(item.talla) && item.color && plano(f.color) === plano(item.color),
    );
    if (candidatas.length === 1) return candidatas[0]!;
    const nombre = [item.producto ?? item.sku, item.color, item.talla].filter(Boolean).join(' · ');
    if (candidatas.length > 1) throw new ErrorValidacion(`Hay más de un producto que encaja con «${nombre}»: usa el SKU de consultar_stock.`, [{ campo: 'items', mensaje: 'Ambiguo.' }]);
    throw new ErrorNoEncontrado(`No encontramos «${nombre}» en el catálogo: consulta el stock primero.`);
  }

  /** El cliente del pedido: el de la conversación, el de su teléfono o uno nuevo (con el teléfono del lead). */
  private async clienteDelPedido(
    tx: PoolClient,
    cuentaId: string,
    p: { persona: { tipo: string; id: string } | null; telefono: string | null; chatwootContactoId: string | null; nombre: string; direccion: string | null },
  ): Promise<{ id: string; nuevo: boolean }> {
    if (p.persona?.tipo === 'cliente' && esUuid(p.persona.id)) {
      const c = await tx.query(`SELECT id FROM clientes WHERE id = $1 AND cuenta_id = $2`, [p.persona.id, cuentaId]);
      if (c.rows[0]) return { id: c.rows[0].id, nuevo: false };
    }
    let telefonoCifrado: string | null = null;
    let hash: string | null = null;
    if (p.persona?.tipo === 'lead' && esUuid(p.persona.id)) {
      const l = await tx.query<{ cliente_id: string | null; telefono_cifrado: string; telefono_hash: string }>(
        `SELECT cliente_id, telefono_cifrado, telefono_hash FROM leads WHERE id = $1 AND cuenta_id = $2`,
        [p.persona.id, cuentaId],
      );
      if (l.rows[0]?.cliente_id) return { id: l.rows[0].cliente_id, nuevo: false };
      if (l.rows[0]) {
        telefonoCifrado = l.rows[0].telefono_cifrado;
        hash = l.rows[0].telefono_hash;
      }
    }
    if (!hash) {
      const identidad = identidadDeContacto(p.telefono, p.chatwootContactoId);
      if (!identidad) throw new ErrorValidacion('Hace falta saber quién compra: la persona de la conversación o su teléfono.', [{ campo: 'telefono', mensaje: 'Falta.' }]);
      hash = this.sellador.hash(identidad);
      telefonoCifrado = this.cifrador.cifrar(identidad);
    }
    const ya = await tx.query<{ id: string }>(`SELECT id FROM clientes WHERE cuenta_id = $1 AND telefono_hash = $2 LIMIT 1`, [cuentaId, hash]);
    if (ya.rows[0]) return { id: ya.rows[0].id, nuevo: false };
    const partes = p.nombre.trim().split(/\s+/);
    const nombres = partes.length > 2 ? partes.slice(0, partes.length - 2).join(' ') : partes[0]!;
    const apellido = partes.length > 2 ? partes.slice(-2).join(' ') : (partes[1] ?? '');
    const id = randomUUID();
    await tx.query(
      `INSERT INTO clientes (id, cuenta_id, nombres_cifrado, primer_apellido_cifrado, telefono_cifrado, telefono_hash, direccion_cifrado, canal_origen, estado)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'whatsapp','activo')`,
      [id, cuentaId, this.cifrador.cifrar(nombres), this.cifrador.cifrar(apellido), telefonoCifrado, hash, p.direccion ? this.cifrador.cifrar(p.direccion) : null],
    );
    return { id, nuevo: true };
  }

  /** Saca `cantidad` del producto de las bodegas activas que lo tengan (las de más existencias primero). */
  private async descontar(tx: PoolClient, cuentaId: string, productoId: string, cantidad: number, referencia: string, nombre: string): Promise<void> {
    await tx.query(`SELECT id FROM inventario_productos WHERE id = $1 FOR UPDATE`, [productoId]);
    const r = await tx.query<{ lote_id: string; bodega_id: string; cantidad: number }>(
      `SELECT lote_id, bodega_id, sum(n)::int AS cantidad FROM (
         SELECT lote_id, bodega_destino_id AS bodega_id, cantidad AS n FROM inventario_movimientos WHERE cuenta_id = $1 AND producto_id = $2 AND bodega_destino_id IS NOT NULL
         UNION ALL
         SELECT lote_id, bodega_origen_id, -cantidad FROM inventario_movimientos WHERE cuenta_id = $1 AND producto_id = $2 AND bodega_origen_id IS NOT NULL
       ) m
       JOIN inventario_bodegas b ON b.id = m.bodega_id AND b.activa
       GROUP BY lote_id, bodega_id HAVING sum(n) > 0
       ORDER BY sum(n) DESC`,
      [cuentaId, productoId],
    );
    const hay = r.rows.reduce((s, f) => s + f.cantidad, 0);
    if (hay < cantidad) {
      throw new ErrorReglaNegocio(hay > 0 ? `De «${nombre}» solo quedan ${hay}.` : `«${nombre}» está agotado.`, [{ campo: 'items', mensaje: `Disponibles: ${hay}.` }]);
    }
    let falta = cantidad;
    for (const f of r.rows) {
      if (falta <= 0) break;
      const sale = Math.min(falta, f.cantidad);
      await tx.query(
        `INSERT INTO inventario_movimientos (cuenta_id, tipo, producto_id, lote_id, bodega_origen_id, cantidad, motivo, referencia, nota)
         VALUES ($1,'salida',$2,$3,$4,$5,'cliente',$6,'Pedido por chat')`,
        [cuentaId, productoId, f.lote_id, f.bodega_id, sale, referencia],
      );
      falta -= sale;
    }
  }

  /**
   * Crea el pedido de la conversación: cliente, orden emitida con sus ítems y precios, salida de inventario y envío
   * («por confirmar»: la contraentrega la confirma el cliente o el equipo; Mercado Pago, el pago). Después, el enlace de
   * pago (si Mercado Pago está conectado) y la alerta si algo quedó bajo su mínimo.
   */
  async crearPedidoInterno(cuerpo: unknown) {
    const cuentaId = await this.cuentaActiva();
    const c = objeto(cuerpo);
    const items = this.leerItems(c['items']);
    const metodoPago = c['metodoPago'];
    const nombre = texto(c['nombre'], 120);
    const ciudad = texto(c['ciudad'], 80);
    const direccion = texto(c['direccion'], 300);
    const costoEnvio = c['costoEnvioCop'] === undefined || c['costoEnvioCop'] === null ? 0 : Number(c['costoEnvioCop']);
    const faltan = [
      ...((METODOS_PAGO as readonly unknown[]).includes(metodoPago) ? [] : [{ campo: 'metodoPago', mensaje: 'mercadopago o contraentrega.' }]),
      ...(nombre ? [] : [{ campo: 'nombre', mensaje: 'Falta el nombre de quien recibe.' }]),
      ...(ciudad ? [] : [{ campo: 'ciudad', mensaje: 'Falta la ciudad.' }]),
      ...(direccion ? [] : [{ campo: 'direccion', mensaje: 'Falta la dirección.' }]),
      ...(Number.isInteger(costoEnvio) && costoEnvio >= 0 ? [] : [{ campo: 'costoEnvioCop', mensaje: 'Un entero desde 0.' }]),
    ];
    if (faltan.length) throw new ErrorValidacion('Faltan datos del pedido.', faltan);
    const personaCruda = objeto(c['persona']);
    const persona = typeof personaCruda['tipo'] === 'string' && typeof personaCruda['id'] === 'string' ? { tipo: personaCruda['tipo'], id: personaCruda['id'] } : null;
    const conversacionId = texto(c['conversacionId'] === undefined ? null : String(c['conversacionId']), 60);
    const contacto = c['chatwootContactoId'];

    const variantes = (await this.db.query<FilaVariante>(`${SELECT_VARIANTES} AND v.activo AND s.activo AND p.activo`, [cuentaId])).rows;
    const lineas = items.map(i => ({ item: i, v: this.variantePara(i, variantes) }));
    const antes = new Map(variantes.map(v => [v.producto_id, v.existencias]));

    const resultado = await this.db.transaccion(async tx => {
      const cliente = await this.clienteDelPedido(tx, cuentaId, {
        persona,
        telefono: texto(c['telefono'], 30),
        chatwootContactoId: contacto === undefined || contacto === null ? null : String(contacto),
        nombre: nombre!,
        direccion,
      });
      const ordenId = randomUUID();
      const orden = await tx.query<{ numero: number }>(
        `INSERT INTO ordenes_servicio (id, cuenta_id, cliente_id, estado, emitida_en, notas) VALUES ($1,$2,$3,'emitida',now(),$4) RETURNING numero`,
        [ordenId, cuentaId, cliente.id, `Pedido por chat (${metodoPago === 'contraentrega' ? 'contraentrega' : 'Mercado Pago'}).`],
      );
      const numero = orden.rows[0]!.numero;
      let subtotal = 0;
      for (const { item, v } of lineas) {
        const descripcion = `${v.servicio} · ${v.color} · ${v.talla}`.slice(0, 200);
        await tx.query(
          `INSERT INTO items_orden (id, orden_id, servicio_id, descripcion, cantidad, precio_unitario_cop) VALUES ($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), ordenId, v.servicio_id, descripcion, item.cantidad, v.precio_referencia_cop],
        );
        subtotal += item.cantidad * v.precio_referencia_cop;
        await this.descontar(tx, cuentaId, v.producto_id, item.cantidad, `Pedido #${numero}`, descripcion);
      }
      await tx.query(
        `INSERT INTO tienda_envios (orden_id, cuenta_id, metodo_pago, estado, ciudad, direccion_cifrado, costo_envio_cop, origen, conversacion_id)
         VALUES ($1,$2,$3,'por_confirmar',$4,$5,$6,'chat',$7)`,
        [ordenId, cuentaId, metodoPago, ciudad, this.cifrador.cifrar(direccion!), costoEnvio, conversacionId],
      );
      return { ordenId, numero, clienteId: cliente.id, clienteNuevo: cliente.nuevo, subtotal };
    });
    const total = resultado.subtotal + costoEnvio;
    await this.auditar(cuentaId, null, randomUUID(), 'tienda_pedido_creado', 'orden', resultado.ordenId, {
      numero: resultado.numero,
      metodoPago,
      items: lineas.length,
      totalCop: total,
      origen: 'chat',
      clienteNuevo: resultado.clienteNuevo,
    });

    const pago = metodoPago === 'mercadopago' ? await this.enlacePago(cuentaId, resultado.clienteId, resultado.ordenId, resultado.numero, total) : null;
    await this.alertarBajoMinimo(cuentaId, lineas.map(l => l.v), antes).catch(error => this.log.warn(`No se pudo revisar el mínimo: ${(error as Error).message.slice(0, 120)}`));

    return {
      numero: resultado.numero,
      estadoOrden: 'emitida',
      metodoPago,
      estadoEnvio: 'por_confirmar' as EstadoEnvio,
      subtotalCop: resultado.subtotal,
      costoEnvioCop: costoEnvio,
      totalCop: total,
      items: lineas.map(({ item, v }) => ({ sku: v.sku, producto: v.servicio, talla: v.talla, color: v.color, cantidad: item.cantidad, precioUnitarioCop: v.precio_referencia_cop })),
      ...(pago ?? {}),
      siguientePaso:
        metodoPago === 'contraentrega'
          ? 'Pídele que confirme el pedido contraentrega (resumen, total y dirección). Con su «sí», usa confirmar_contraentrega. Sin confirmar no se despacha. Despacho: sale en el siguiente despacho hábil y la transportadora le avisa con la guía; nunca digas un día exacto de salida ni de entrega.'
          : pago?.enlacePago
            ? 'Comparte el enlace de pago. El pedido se confirma cuando el pago quede validado.'
            : 'Dile que el equipo le envía el enlace de pago por este chat en breve; el pedido se confirma con el pago.',
    };
  }

  /** El cobro con Mercado Pago: el pago queda en «Pagos» (con su enlace); solo se comparte el enlace si Mercado Pago está conectado. */
  private async enlacePago(cuentaId: string, clienteId: string, ordenId: string, numero: number, total: number): Promise<{ enlacePago: string | null; pagoModo: 'real' | 'simulado' | 'sin_enlace' }> {
    const id = randomUUID();
    let url: string | null = null;
    let preferencia: string | null = null;
    let modo: 'real' | 'simulado' | 'sin_enlace' = 'sin_enlace';
    try {
      const m = await this.pagos.modo();
      if (m.modo !== 'incompleto') {
        const creado = await this.pagos.crearEnlace({ pagoId: id, montoCop: total, descripcion: `Pedido #${numero}`, referencia: id });
        url = creado.url;
        preferencia = creado.idExterno;
        modo = m.modo === 'real' ? 'real' : 'simulado';
      }
    } catch (error) {
      this.log.warn(`Sin enlace de pago para el pedido #${numero}: ${(error as Error).message.slice(0, 120)}`);
    }
    try {
      await this.db.query(
        `INSERT INTO pagos (id, cuenta_id, cliente_id, orden_id, concepto, monto_cop, estado, mp_preference_id, enlace_pago)
         VALUES ($1,$2,$3,$4,$5,$6,'iniciado',$7,$8)`,
        [id, cuentaId, clienteId, ordenId, `Pedido #${numero}`, total, preferencia, url],
      );
    } catch (error) {
      this.log.warn(`No se registró el pago del pedido #${numero}: ${(error as Error).message.slice(0, 120)}`);
    }
    // El enlace simulado no cobra: al cliente solo se le da el real.
    return { enlacePago: modo === 'real' ? url : null, pagoModo: modo };
  }

  /** Si la venta dejó algo bajo su mínimo (y antes no lo estaba), avisa por el correo de «Avisos de la plataforma» y lo audita. */
  private async alertarBajoMinimo(cuentaId: string, vendidas: FilaVariante[], antes: Map<string, number>): Promise<void> {
    const ids = [...new Set(vendidas.map(v => v.producto_id))];
    const r = await this.db.query<{ id: string; nombre: string; stock_minimo: number; existencias: number }>(
      `WITH e AS (${EXISTENCIAS_POR_PRODUCTO})
       SELECT p.id, p.nombre, p.stock_minimo, coalesce(e.cantidad, 0)::int AS existencias
         FROM inventario_productos p LEFT JOIN e ON e.producto_id = p.id
        WHERE p.cuenta_id = $1 AND p.id = ANY($2::uuid[]) AND p.activo AND p.stock_minimo > 0`,
      [cuentaId, ids],
    );
    const nuevos = r.rows.filter(f => f.existencias < f.stock_minimo && (antes.get(f.id) ?? 0) >= f.stock_minimo);
    if (!nuevos.length) return;
    await this.auditar(cuentaId, null, randomUUID(), 'inventario_bajo_minimo', 'inventario_producto', null, {
      productos: nuevos.map(f => ({ producto: f.nombre, existencias: f.existencias, stockMinimo: f.stock_minimo })),
    });
    const lista = await this.db.query<{ destinatarios: string[] | null }>(`SELECT destinatarios FROM avisos_plataforma WHERE id = 1`);
    const destinatarios = Array.isArray(lista.rows[0]?.destinatarios) ? lista.rows[0]!.destinatarios! : [];
    if (!destinatarios.length) return;
    const correo = {
      tipo: 'reporte',
      asunto: nuevos.length === 1 ? `Inventario bajo el mínimo: ${nuevos[0]!.nombre}` : `Inventario bajo el mínimo: ${nuevos.length} productos`,
      titulo: 'Hay productos bajo su stock mínimo',
      filas: [...nuevos.map(f => [f.nombre, `Quedan ${f.existencias} (mínimo ${f.stock_minimo})`]), ['Cuándo', FECHA.format(new Date())]],
      nota: 'Lo ves también en el CRM, en Inventario › Alertas. Registra la entrada cuando llegue la reposición.',
      pie: 'Este aviso lo envía el CRM cuando una venta deja un producto bajo su mínimo. Los correos que lo reciben se cambian en Conexiones › Avisos de la plataforma.',
    };
    await this.db.query(
      `INSERT INTO avisos_marketing_envios (id, cuenta_id, creado_por, alcance, motivo, quien, destinatarios, estado, correo)
       VALUES ($1, $2, NULL, 'reporte', NULL, 'CRM', $3::text[], 'pendiente', $4::jsonb)`,
      [randomUUID(), cuentaId, destinatarios, JSON.stringify(correo)],
    );
  }

  private numero(crudo: unknown): number {
    const n = Number(String(crudo ?? '').replace(/^#/, '').trim());
    if (!Number.isInteger(n) || n < 1) throw new ErrorValidacion('Número de pedido inválido.', [{ campo: 'numero', mensaje: 'Un número como 1023.' }]);
    return n;
  }

  /** Estado del pedido para el cliente: sin datos personales (ni nombre ni dirección). */
  async estadoPedidoInterno(numeroCrudo: unknown) {
    const cuentaId = await this.cuentaActiva();
    const numero = this.numero(numeroCrudo);
    await this.confirmarPagados(cuentaId);
    const filas = await this.filasEnvio(cuentaId, { numero });
    const f = filas[0];
    if (!f) {
      const orden = await this.db.query<{ estado: string }>(`SELECT estado FROM ordenes_servicio WHERE cuenta_id = $1 AND numero = $2`, [cuentaId, numero]);
      if (!orden.rows[0]) return { encontrado: false, numero };
      return { encontrado: true, numero, estadoOrden: orden.rows[0].estado, envio: null };
    }
    const items = (await this.itemsDe([f.orden_id])).get(f.orden_id) ?? [];
    return {
      encontrado: true,
      numero,
      estadoOrden: f.estado_orden,
      totalCop: f.subtotal + f.costo_envio_cop,
      items: items.map(i => ({ descripcion: i.descripcion, cantidad: i.cantidad })),
      envio: {
        metodoPago: f.metodo_pago,
        estado: f.estado,
        transportadora: f.transportadora,
        guia: f.guia,
        ciudad: f.ciudad,
        confirmado: !!f.confirmado_en,
        despachadoEn: iso(f.despachado_en),
        entregadoEn: iso(f.entregado_en),
      },
      creadoEn: iso(f.creado_en),
    };
  }

  /** El último pedido de quien escribe (cliente de la conversación, o el del lead o de su teléfono), cuando no da el número. */
  async ultimoPedidoInterno(tipo: unknown, id: unknown) {
    const cuentaId = await this.cuentaActiva();
    if ((tipo !== 'cliente' && tipo !== 'lead') || typeof id !== 'string' || !esUuid(id)) return { encontrado: false, motivo: 'sin_persona' };
    let clienteId: string | null = null;
    if (tipo === 'cliente') {
      clienteId = (await this.db.query<{ id: string }>(`SELECT id FROM clientes WHERE id = $1 AND cuenta_id = $2`, [id, cuentaId])).rows[0]?.id ?? null;
    } else {
      const l = (await this.db.query<{ cliente_id: string | null; telefono_hash: string }>(`SELECT cliente_id, telefono_hash FROM leads WHERE id = $1 AND cuenta_id = $2`, [id, cuentaId])).rows[0];
      clienteId = l?.cliente_id ?? (l ? (await this.db.query<{ id: string }>(`SELECT id FROM clientes WHERE cuenta_id = $1 AND telefono_hash = $2 LIMIT 1`, [cuentaId, l.telefono_hash])).rows[0]?.id ?? null : null);
    }
    if (!clienteId) return { encontrado: false, motivo: 'sin_pedidos' };
    const o = await this.db.query<{ numero: number }>(
      `SELECT o.numero FROM ordenes_servicio o JOIN tienda_envios e ON e.orden_id = o.id WHERE o.cuenta_id = $1 AND o.cliente_id = $2 ORDER BY o.emitida_en DESC NULLS LAST, o.numero DESC LIMIT 1`,
      [cuentaId, clienteId],
    );
    if (!o.rows[0]) return { encontrado: false, motivo: 'sin_pedidos' };
    return { ...(await this.estadoPedidoInterno(o.rows[0].numero)), esElUltimo: true };
  }

  /** El cliente confirma por el chat su pedido contraentrega. */
  async confirmarPedidoInterno(numeroCrudo: unknown) {
    const cuentaId = await this.cuentaActiva();
    const numero = this.numero(numeroCrudo);
    const filas = await this.filasEnvio(cuentaId, { numero });
    const f = filas[0];
    if (!f) throw new ErrorNoEncontrado('No encontramos ese pedido.');
    if (f.metodo_pago !== 'contraentrega') throw new ErrorReglaNegocio('Ese pedido no es contraentrega: se confirma con el pago.');
    const r = await this.confirmar(cuentaId, f.orden_id, 'cliente');
    if (r === 'confirmado') await this.auditar(cuentaId, null, randomUUID(), 'tienda_envio_confirmado', 'tienda_envio', f.orden_id, { por: 'cliente', numero });
    return {
      numero,
      confirmado: true,
      yaEstaba: r === 'ya_confirmado',
      estadoEnvio: r === 'confirmado' ? 'confirmado' : f.estado,
      despacho: 'Sale en el siguiente despacho hábil; cuando salga, la transportadora le avisa con el número de guía. La entrega toma el tiempo estimado de su ciudad (dilo como rango de días hábiles). Nunca digas un día exacto de salida ni de entrega (ni «mañana», ni «el lunes»).',
    };
  }

  private async auditar(cuentaId: string, actorId: string | null, solicitudId: string, accion: string, recurso: string, recursoId: string | null, despues: Record<string, unknown>): Promise<void> {
    await this.auditor
      .registrar({ cuentaId, actorId, accion, recurso, recursoId, antes: null, despues, solicitudId })
      .catch(error => this.log.warn(`No se pudo auditar ${accion}: ${(error as Error).message.slice(0, 120)}`));
  }
}
