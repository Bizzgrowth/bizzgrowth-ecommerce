import { CasosTienda } from './casos-tienda';
import { ControladorTienda, ControladorTiendaInterno } from './controlador-tienda';

/**
 * Lo que `app.module.ts` registra del módulo «Tienda» (variantes por talla y color, pedidos por chat y envíos). Usa
 * `BaseDatos`, `Auditor`, `Cifrador`, `SelladorBusqueda` y `PagosMercadoPago`, que ya registra la aplicación.
 */
export const CONTROLADORES_TIENDA = [ControladorTienda, ControladorTiendaInterno];
export const PROVEEDORES_TIENDA = [CasosTienda];
