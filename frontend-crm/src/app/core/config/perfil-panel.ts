/**
 * Perfil del panel por sector: qué módulos se ocultan del menú y con qué nombre se ven los que quedan, para que el
 * mismo CRM hable el idioma de cada negocio sin borrar código. Se elige en `config.js` (`window.BIZZ_CONFIG.perfilPanel`,
 * editable sin recompilar); sin perfil, el panel queda como siempre.
 *
 * Ocultar un módulo solo lo quita del menú: sus permisos, rutas y API siguen iguales.
 */
export interface PerfilPanel {
  /** Rutas del menú que no se muestran. */
  ocultar: readonly string[];
  /** Nombre de un módulo (por su ruta) en este sector: en el menú, las migas y el título de su pantalla. */
  rotulos: Readonly<Record<string, string>>;
  /** Descripción de la pantalla (por su ruta), bajo el título. */
  descripciones: Readonly<Record<string, string>>;
  /** Otros textos de una pantalla que nombran el módulo (p. ej. el botón de crear), por una clave propia. */
  textos: Readonly<Record<string, string>>;
  /** Bloques de una pantalla que no aplican al sector (p. ej. las citas de hoy en el Inicio). */
  bloquesOcultos: readonly string[];
  /** La marca del negocio en la barra lateral y la pestaña del navegador; sin ella, la del producto. */
  marca?: { nombre: string; sufijo: string; inicial: string; color: string };
  /** Sin foto, iniciales sobrias en lugar del avatar dibujado (las caritas animadas). */
  avataresIniciales?: boolean;
}

export const PERFILES_PANEL: Readonly<Record<string, PerfilPanel>> = {
  /** Tienda de ropa en línea: vende por chat, cobra con Mercado Pago o contraentrega y despacha por transportadora. */
  tienda_ropa: {
    // Solo queda lo que resuelve la tienda: stock y talla, pedidos y envíos, contraentrega, stock bajo y recompra.
    ocultar: [
      '/panel/agenda', '/panel/seguimiento', '/panel/documentos',
      '/panel/leads', '/panel/pipeline-asesoras', '/panel/pagos', '/panel/promociones', '/panel/servicios',
      '/panel/ejecutivo', '/panel/auditoria', '/panel/exportar',
      '/panel/usuarios', '/panel/etiquetas', '/panel/conexiones', '/panel/cuentas',
    ],
    rotulos: {
      '/panel': 'Inicio',
      '/panel/ordenes': 'Pedidos',
      '/panel/inventario': 'Productos e inventario',
      '/panel/servicios': 'Catálogo y precios',
      '/panel/promociones': 'Descuentos y códigos',
      '/panel/campanas': 'Recompra y novedades',
    },
    descripciones: {
      '/panel/ordenes': 'Los pedidos de la tienda: lo que lleva cada uno, cómo se paga y en qué va el envío.',
      '/panel/inventario': 'Cada prenda por talla y color, con sus existencias en bodega.',
    },
    textos: {
      'ordenes.nueva': 'Nuevo pedido',
      'inicio.clientes_propios': 'Los que creaste o atiendes',
      'tareas.vacio': 'Las tareas se crean en la ficha de cada lead o cliente.',
    },
    // Sin citas en una tienda: ni «Citas de hoy» en el Inicio ni «Ejecutados del día» en Pedidos; las cifras de
    // Pedidos son las de la tienda (por confirmar, por despachar, en camino).
    avataresIniciales: true,
    marca: { nombre: 'Nativa Moda', sufijo: 'con Bizzgrowth CRM', inicial: 'N', color: '#7C3AED' },
    bloquesOcultos: ['inicio.citas', 'ordenes.ejecutados', 'ordenes.cifras_servicios', 'inventario.vencimientos'],
  },
};

/** El perfil elegido en `config.js`, o ninguno. */
export function perfilPanel(): PerfilPanel | null {
  const config = (globalThis as { BIZZ_CONFIG?: { perfilPanel?: unknown } }).BIZZ_CONFIG;
  const clave = typeof config?.perfilPanel === 'string' ? config.perfilPanel : '';
  return PERFILES_PANEL[clave] ?? null;
}

/** El nombre del módulo en el perfil activo; sin perfil o sin cambio, `defecto`. */
export function rotuloModulo(ruta: string, defecto: string): string {
  return perfilPanel()?.rotulos[ruta] ?? defecto;
}

/** La descripción de la pantalla en el perfil activo; sin perfil o sin cambio, `defecto`. */
export function descripcionModulo(ruta: string, defecto: string): string {
  return perfilPanel()?.descripciones[ruta] ?? defecto;
}

/** Un texto de pantalla del perfil activo; sin perfil o sin cambio, `null` (la pantalla usa el suyo). */
export function textoPerfil(clave: string): string | null {
  return perfilPanel()?.textos[clave] ?? null;
}

/** El bloque no aplica al sector del perfil activo. */
export function bloqueOculto(clave: string): boolean {
  return perfilPanel()?.bloquesOcultos.includes(clave) ?? false;
}

/** Aplica el perfil al menú: quita lo oculto y pone los nombres del sector. */
export function menuConPerfil<S extends { ruta: string; texto?: string }, G extends { secciones: S[] }>(grupos: G[]): G[] {
  const perfil = perfilPanel();
  if (!perfil) return grupos;
  return grupos.map(grupo => ({
    ...grupo,
    secciones: grupo.secciones
      .filter(s => !perfil.ocultar.includes(s.ruta))
      .map(s => (perfil.rotulos[s.ruta] ? { ...s, texto: perfil.rotulos[s.ruta] } : s)),
  }));
}
