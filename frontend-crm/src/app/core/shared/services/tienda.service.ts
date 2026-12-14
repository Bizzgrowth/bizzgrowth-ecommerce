import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { ApiService } from './api.service';

/** Prefijo de una foto guardada en el material del asistente: `material:<clave>`. */
const PREFIJO_MATERIAL = 'material:';

export type MetodoPagoTienda = 'mercadopago' | 'contraentrega';

export type EstadoEnvio =
  | 'por_confirmar'
  | 'confirmado'
  | 'preparando'
  | 'despachado'
  | 'en_transito'
  | 'entregado'
  | 'devuelto'
  | 'cancelado';

/** El envío de un pedido de la tienda (uno por orden). */
export interface EnvioVista {
  metodoPago: MetodoPagoTienda;
  estado: EstadoEnvio;
  transportadora: string | null;
  guia: string | null;
  ciudad: string | null;
  costoEnvioCop: number | null;
  origen: 'chat' | 'panel' | null;
  confirmadoEn: string | null;
  despachadoEn: string | null;
  entregadoEn: string | null;
}

/** Una orden con su envío, como la muestra la vista «Envíos» de Órdenes. */
export interface PedidoEnvioVista {
  ordenId: string;
  numero: number;
  cliente: string;
  totalCop: number | null;
  estadoOrden: string | null;
  creadoEn: string | null;
  /** Lo que lleva el pedido, en una línea: «Vestido de lino · Negro · M × 2, …». */
  articulos: string;
  envio: EnvioVista;
}

/** Una talla/color de una prenda, con sus existencias reales del inventario. */
export interface VarianteVista {
  id: string;
  servicioId: string;
  prenda: string;
  productoId: string;
  talla: string;
  color: string;
  sku: string;
  existencias: number;
  stockMinimo: number;
  bajoMinimo: boolean;
  fotoUrl: string | null;
  activo: boolean;
}

export interface CambioEnvio {
  estado?: EstadoEnvio;
  transportadora?: string;
  guia?: string;
}

type Crudo = Record<string, unknown>;

function lista(respuesta: unknown): Crudo[] {
  if (Array.isArray(respuesta)) return respuesta as Crudo[];
  const r = respuesta as { items?: unknown; datos?: unknown } | null;
  if (r && Array.isArray(r.items)) return r.items as Crudo[];
  if (r && Array.isArray(r.datos)) return r.datos as Crudo[];
  return [];
}

function texto(...valores: unknown[]): string | null {
  for (const v of valores) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

function numero(...valores: unknown[]): number | null {
  for (const v of valores) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

function nombreDe(valor: unknown): string | null {
  if (!valor || typeof valor !== 'object') return texto(valor);
  const o = valor as Crudo;
  const completo = [texto(o['nombres'], o['nombre']), texto(o['apellidos'])].filter(Boolean).join(' ');
  return texto(o['nombreCompleto'], completo);
}

/** Lee el pedido tolerando que el envío venga anidado (`envio`) o plano en la misma fila. */
function aPedido(c: Crudo): PedidoEnvioVista {
  const e = (c['envio'] && typeof c['envio'] === 'object' ? c['envio'] : c) as Crudo;
  return {
    ordenId: String(c['ordenId'] ?? c['id'] ?? e['ordenId'] ?? ''),
    numero: numero(c['numero'], c['ordenNumero']) ?? 0,
    cliente: texto(c['clienteNombre'], nombreDe(c['cliente']), c['nombre']) ?? 'Cliente',
    totalCop: numero(c['totalCop'], c['total']),
    estadoOrden: texto(c['estadoOrden'], c['estado'] !== e['estado'] ? c['estado'] : null),
    creadoEn: texto(c['creadoEn'], c['emitidaEn'], e['creadoEn']),
    articulos: (Array.isArray(c['items']) ? (c['items'] as Crudo[]) : [])
      .map(i => {
        const cantidad = numero(i['cantidad']) ?? 1;
        const nombre = texto(i['descripcion'], i['producto'], i['nombre']) ?? '';
        return nombre ? `${nombre}${cantidad > 1 ? ` × ${cantidad}` : ''}` : '';
      })
      .filter(Boolean)
      .join(', '),
    envio: {
      metodoPago: (texto(e['metodoPago']) ?? 'contraentrega') as MetodoPagoTienda,
      estado: (texto(e['estado'], e['estadoEnvio']) ?? 'por_confirmar') as EstadoEnvio,
      transportadora: texto(e['transportadora']),
      guia: texto(e['guia']),
      ciudad: texto(e['ciudad']),
      costoEnvioCop: numero(e['costoEnvioCop'], c['costoEnvioCop']),
      origen: (texto(e['origen']) as 'chat' | 'panel' | null) ?? null,
      confirmadoEn: texto(e['confirmadoEn']),
      despachadoEn: texto(e['despachadoEn']),
      entregadoEn: texto(e['entregadoEn']),
    },
  };
}

function aVariante(c: Crudo): VarianteVista {
  const existencias = numero(c['existencias'], c['stock']) ?? 0;
  const stockMinimo = numero(c['stockMinimo'], c['minimo']) ?? 0;
  return {
    id: String(c['id'] ?? c['sku'] ?? ''),
    servicioId: String(c['servicioId'] ?? ''),
    prenda: texto(c['servicioNombre'], c['prenda'], nombreDe(c['servicio']), c['nombre']) ?? 'Prenda',
    productoId: String(c['productoId'] ?? ''),
    talla: texto(c['talla']) ?? '',
    color: texto(c['color']) ?? '',
    sku: texto(c['sku'], c['codigoBarras']) ?? '',
    existencias,
    stockMinimo,
    bajoMinimo: typeof c['bajoMinimo'] === 'boolean' ? (c['bajoMinimo'] as boolean) : existencias <= stockMinimo,
    fotoUrl: texto(c['fotoUrl'], c['foto']),
    activo: c['activo'] !== false,
  };
}

/**
 * `/api/tienda` (extensión «tienda»): las tallas y colores de cada prenda y el envío de cada pedido. Usa los permisos
 * de Órdenes e Inventario.
 */
@Injectable({ providedIn: 'root' })
export class TiendaService {
  private api = inject(ApiService);
  /** Fotos ya descargadas (clave del material → URL local del archivo), para no pedirlas en cada recarga. */
  private fotos = new Map<string, string | null>();

  variantes(): Observable<VarianteVista[]> {
    return this.api
      .get<unknown>('tienda/variantes', undefined, { sinVelo: true })
      .pipe(
        map(r => lista(r).map(aVariante)),
        switchMap(vs => this.conFotos(vs)),
      );
  }

  /**
   * Las fotos `material:<clave>` viven en el material del asistente y se sirven con la sesión del CRM: se buscan por
   * su clave, se descargan una vez y se muestran desde los datos del archivo. Si algo falla, la fila queda sin
   * foto (con la inicial de la prenda), nunca con un error.
   */
  private conFotos(vs: VarianteVista[]): Observable<VarianteVista[]> {
    const claves = [...new Set(vs.map(v => v.fotoUrl ?? '').filter(f => f.startsWith(PREFIJO_MATERIAL)).map(f => f.slice(PREFIJO_MATERIAL.length)))];
    const faltan = claves.filter(c => !this.fotos.has(c));
    const aplicar = () => {
      const resueltas = vs.map(v =>
        v.fotoUrl?.startsWith(PREFIJO_MATERIAL) ? { ...v, fotoUrl: this.fotos.get(v.fotoUrl.slice(PREFIJO_MATERIAL.length)) ?? null } : v,
      );
      // Un color sin foto propia muestra la de otro color de la misma prenda: la fila sigue diciendo qué prenda es.
      const dePrenda = new Map<string, string>();
      for (const v of resueltas) if (v.fotoUrl && !dePrenda.has(v.servicioId || v.prenda)) dePrenda.set(v.servicioId || v.prenda, v.fotoUrl);
      return resueltas.map(v => (v.fotoUrl ? v : { ...v, fotoUrl: dePrenda.get(v.servicioId || v.prenda) ?? null }));
    };
    if (!faltan.length) return of(aplicar());
    return this.api.get<{ items?: { id: string; clave: string }[] }>('catalogo-agente/material', undefined, { sinVelo: true }).pipe(
      catchError(() => of({ items: [] })),
      switchMap(material => {
        const ids = new Map((material.items ?? []).map(m => [m.clave, m.id]));
        const descargas = faltan.map(clave => {
          const id = ids.get(clave);
          if (!id) return of([clave, null] as const);
          return this.api.get<{ tipoMime?: string; base64?: string }>(`catalogo-agente/material/${encodeURIComponent(id)}/archivo`, undefined, { sinVelo: true }).pipe(
            map(archivo => [clave, archivo.base64 && archivo.tipoMime?.startsWith('image/') ? `data:${archivo.tipoMime};base64,${archivo.base64}` : null] as const),
            catchError(() => of([clave, null] as const)),
          );
        });
        return forkJoin(descargas);
      }),
      map(pares => {
        for (const [clave, url] of pares) this.fotos.set(clave, url);
        return aplicar();
      }),
    );
  }

  envios(estado?: EstadoEnvio): Observable<PedidoEnvioVista[]> {
    return this.api.get<unknown>('tienda/envios', { estado }).pipe(map(r => lista(r).map(aPedido)));
  }

  /** El equipo confirma con el cliente una contraentrega: desde ahí se puede despachar. */
  confirmar(ordenId: string): Observable<unknown> {
    return this.api.post<unknown>(`tienda/envios/${ordenId}/confirmar`);
  }

  cambiar(ordenId: string, cambio: CambioEnvio): Observable<unknown> {
    return this.api.patch<unknown>(`tienda/envios/${ordenId}`, cambio);
  }
}
