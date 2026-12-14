import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Contexto } from '../../nucleo/contexto';
import { Permiso, Publico } from '../../nucleo/decoradores';
import { GuardiaServicio } from '../../nucleo/guardia-servicio';
import { CasosTienda } from './casos-tienda';

type Peticion = { contexto: Contexto };


/**
 * `/api/tienda` (panel, sesión de una persona). Variantes con el permiso de Inventario; envíos con el de Órdenes para
 * ver e Inventario para cambiarlos (quien despacha mueve mercancía).
 *
 *   GET   /tienda/variantes                 ?servicioId
 *   POST  /tienda/variantes                 { servicioId, productoId, talla, color, sku, fotoUrl? }
 *   GET   /tienda/envios                    ?estado
 *   POST  /tienda/envios                    { ordenId, metodoPago, estado?, transportadora?, guia?, ciudad?, direccion?, costoEnvioCop? }
 *   PATCH /tienda/envios/:ordenId           { estado?, transportadora?, guia? }
 *   POST  /tienda/envios/:ordenId/confirmar la contraentrega (o el pago) confirmada por el equipo
 */
@Controller('tienda')
export class ControladorTienda {
  constructor(@Inject(CasosTienda) private readonly casos: CasosTienda) {}

  @Get('variantes')
  @Permiso('inventario:gestionar')
  variantes(@Req() p: Peticion, @Query('servicioId') servicioId?: string) {
    return this.casos.listarVariantes(p.contexto, { servicioId });
  }

  @Post('variantes')
  @Permiso('inventario:gestionar')
  crearVariante(@Req() p: Peticion, @Body() cuerpo: unknown) {
    return this.casos.crearVariante(p.contexto, cuerpo);
  }

  @Get('envios')
  @Permiso('orden:leer')
  envios(@Req() p: Peticion, @Query('estado') estado?: string) {
    return this.casos.listarEnvios(p.contexto, estado);
  }

  @Post('envios')
  @Permiso('inventario:gestionar')
  crearEnvio(@Req() p: Peticion, @Body() cuerpo: unknown) {
    return this.casos.crearEnvio(p.contexto, cuerpo);
  }

  @Patch('envios/:ordenId')
  @Permiso('inventario:gestionar')
  actualizarEnvio(@Req() p: Peticion, @Param('ordenId') ordenId: string, @Body() cuerpo: unknown) {
    return this.casos.actualizarEnvio(p.contexto, ordenId, cuerpo);
  }

  @Post('envios/:ordenId/confirmar')
  @HttpCode(200)
  @Permiso('inventario:gestionar')
  confirmar(@Req() p: Peticion, @Param('ordenId') ordenId: string) {
    return this.casos.confirmarEnvio(p.contexto, ordenId);
  }
}

/**
 * Lo que usa el agente de IA (ADR-018), con el token de servicio, como el resto de `/api/interno/agente`:
 *
 *   GET  /interno/agente/tienda/estado                     { activa, variantes, conAgenda }
 *   GET  /interno/agente/tienda/stock?consulta=&talla=&color=
 *   POST /interno/agente/tienda/pedidos                    crea el pedido de la conversación
 *   GET  /interno/agente/tienda/pedidos/:numero            estado y guía (sin datos personales)
 *   GET  /interno/agente/tienda/ultimo-pedido?tipo=&id=    el último pedido de la persona de la conversación
 *   POST /interno/agente/tienda/pedidos/:numero/confirmar  el cliente confirma la contraentrega
 */
@Controller('interno/agente/tienda')
@Publico()
@UseGuards(GuardiaServicio)
export class ControladorTiendaInterno {
  constructor(@Inject(CasosTienda) private readonly casos: CasosTienda) {}

  @Get('estado')
  estado() {
    return this.casos.estadoInterno();
  }

  @Get('stock')
  stock(@Query('consulta') consulta?: string, @Query('talla') talla?: string, @Query('color') color?: string) {
    return this.casos.stockInterno(consulta, talla, color);
  }

  @Post('pedidos')
  crearPedido(@Body() cuerpo: unknown) {
    return this.casos.crearPedidoInterno(cuerpo);
  }

  @Get('ultimo-pedido')
  ultimoPedido(@Query('tipo') tipo?: string, @Query('id') id?: string) {
    return this.casos.ultimoPedidoInterno(tipo, id);
  }

  @Get('pedidos/:numero')
  pedido(@Param('numero') numero: string) {
    return this.casos.estadoPedidoInterno(numero);
  }

  @Post('pedidos/:numero/confirmar')
  @HttpCode(200)
  confirmar(@Param('numero') numero: string) {
    return this.casos.confirmarPedidoInterno(numero);
  }
}
