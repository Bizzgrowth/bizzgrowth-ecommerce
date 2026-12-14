import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ejecutarTienda, HERRAMIENTAS_TIENDA, instruccionesTienda, numeroPedido, type CrmTienda } from '../src/cerebro/tienda';

test('tienda: las cuatro herramientas y el número de pedido', () => {
  assert.deepEqual(HERRAMIENTAS_TIENDA.map((h) => h.function.name), ['consultar_stock', 'crear_pedido', 'estado_pedido', 'confirmar_contraentrega']);
  assert.equal(numeroPedido('#1023'), 1023);
  assert.equal(numeroPedido(1023), 1023);
  assert.equal(numeroPedido('abc'), null);
  assert.match(instruccionesTienda(false), /nunca los ofrezcas/);
});

test('tienda: crear_pedido manda la persona y la conversación; la contraentrega exige su sí', async () => {
  const pedidos: Record<string, unknown>[] = [];
  const crm: CrmTienda = {
    tiendaCrearPedido: async (p) => (pedidos.push(p), { numero: 1000, totalCop: 189000 }),
    tiendaConfirmarPedido: async (n) => ({ numero: n, confirmado: true }),
    tiendaPedido: async () => ({ encontrado: false }),
  };
  const marcas: string[] = [];
  const c = { crm, conversacionId: '77', persona: { tipo: 'lead', id: 'x' }, marcas };
  const r = JSON.parse((await ejecutarTienda('crear_pedido', { items: [{ sku: 'VLI-NEG-M', cantidad: 1 }], metodoPago: 'contraentrega', nombre: 'Ana Pérez', ciudad: 'Medellín', direccion: 'Cra 1 # 2-3' }, c))!);
  assert.equal(r.numero, 1000);
  assert.equal(pedidos[0]!['conversacionId'], '77');
  assert.deepEqual(pedidos[0]!['persona'], { tipo: 'lead', id: 'x' });
  const sinSi = JSON.parse((await ejecutarTienda('confirmar_contraentrega', { numero: 1000, confirmaElla: false }, c))!);
  assert.equal(sinSi.ok, false);
  const conSi = JSON.parse((await ejecutarTienda('confirmar_contraentrega', { numero: '#1000', confirmaElla: true }, c))!);
  assert.equal(conSi.confirmado, true);
  const no = JSON.parse((await ejecutarTienda('estado_pedido', { numero: 9 }, c))!);
  assert.equal(no.encontrado, false);
  assert.equal(await ejecutarTienda('buscar_servicio', {}, c), null);
});
