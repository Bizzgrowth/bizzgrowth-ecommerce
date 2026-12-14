#!/usr/bin/env node
// Datos «vividos» de NATIVA MODA (tienda de ropa que vende por WhatsApp e Instagram) para un CRM recién instalado.
//
// Deja el negocio como lo usaría la tienda: catálogo de prendas (servicios con precio en COP), variantes talla/color con
// SKU y stock mínimo en inventario, dos bodegas con existencias, fotos para que la IA las mande, promociones, pipeline
// «Ventas por chat» con leads, clientes, pedidos con su envío (incluido el #1023) y una campaña de recompra en borrador.
// Usa SOLO la API (login y token Bearer). No manda mensajes ni envía ni aprueba campañas.
//
// Uso (desde la carpeta del repo, donde está el .env):
//   node scripts/datos-nativa.mjs [URL]
//
// Variables (o argumento posicional para la URL):
//   CRM_URL         por defecto http://localhost:<API_PUERTO del .env, o 4400>
//   CRM_EMAIL       por defecto SEED_OWNER_EMAIL del .env, o owner@crm.local
//   CRM_CUENTA_ID   el negocio donde cargar (si el usuario es de plataforma); por defecto el primero activo
//   CRM_CONTRASENA  si falta se lee SEED_OWNER_PASSWORD del .env (no se imprime)
//   NATIVA_FOTOS    carpeta de las fotos (por defecto datos-nativa/fotos)
//
// Es seguro repetirlo: cada parte busca lo que ya existe (por código, SKU, nombre o teléfono) y solo crea lo que falta.
// Todos los teléfonos son inventados (+57 300 000 0xxx) y los correos, @ejemplo.test.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function leerEnv() {
  try {
    const salida = {};
    for (const linea of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(linea);
      if (m) salida[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
    return salida;
  } catch {
    return {};
  }
}

const env = leerEnv();
const URL_BASE = (process.argv[2] ?? process.env.CRM_URL ?? `http://localhost:${env.API_PUERTO || '4400'}`).replace(/\/+$/, '');
const EMAIL = process.env.CRM_EMAIL ?? env.SEED_OWNER_EMAIL ?? 'owner@crm.local';
const CONTRASENA = process.env.CRM_CONTRASENA ?? env.SEED_OWNER_PASSWORD;
const CARPETA_FOTOS = process.env.NATIVA_FOTOS ?? join('datos-nativa', 'fotos');
if (!CONTRASENA) {
  console.error('Falta la contraseña: define CRM_CONTRASENA o SEED_OWNER_PASSWORD en el .env del directorio actual.');
  process.exit(2);
}

let token = '';
let cuentaId = '';
let fallos = 0;

async function api(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${URL_BASE}/api${ruta}`, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cuentaId ? { 'x-cuenta-id': cuentaId } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await respuesta.text();
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = texto;
  }
  if (!respuesta.ok) {
    const error = new Error(`${metodo} ${ruta} -> ${respuesta.status} ${typeof datos === 'string' ? datos : JSON.stringify(datos)}`.slice(0, 500));
    error.estado = respuesta.status;
    throw error;
  }
  return datos;
}

/** Un paso que no debe tumbar a los demás: se anota y se sigue. */
async function intentar(que, fn) {
  try {
    return await fn();
  } catch (e) {
    fallos += 1;
    console.warn(`  ! ${que}: ${e.message}`);
    return null;
  }
}

const lista = (r) => (Array.isArray(r) ? r : (r?.items ?? r?.datos ?? r?.filas ?? r?.resultados ?? []));
const pad = (n) => String(n).padStart(2, '0');
const fechaCorta = (dias) => {
  const d = new Date(Date.now() - 5 * 3600_000 + dias * 86400_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const clave = (s) => sinTildes(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

//*********************************************************//
//****  Catálogo                                         ****//
//*********************************************************//

const T_SUP = ['S', 'M', 'L', 'XL'];
const T_MUJER = ['XS', 'S', 'M', 'L'];
const T_JEAN = ['28', '30', '32', '34', '36'];

// Stock por talla (en el orden de `tallas`). Tres variantes quedan a propósito bajo el mínimo (alerta visible):
// Camiseta Básica Negro M (1), Jean Mom Azul claro 12 (1) y Blusa de Satín Negro L (0, agotada).
// [prefijoSku, nombre, categoría, precio COP, guía, tallas, descripción, sinónimos, foto, color de la foto, colores {color: [stock…]}]
const CATALOGO = [
  ['CJC', 'Chaqueta de Jean Clásica', 'Chaquetas', 189900, 'superior', ['XS', 'S', 'M', 'L', 'XL'],
    'Chaqueta de jean 100 % algodón, corte recto, botones metálicos y dos bolsillos al pecho.',
    ['chaqueta jean', 'chaqueta de mezclilla', 'denim'], 'chaqueta-jean-clasica.jpg', 'Azul',
    { Azul: [2, 6, 3, 5, 3] }],
  ['CBL', 'Chaqueta Bomber Liviana', 'Chaquetas', 219900, 'superior', T_SUP,
    'Bomber liviana con cremallera, puños en rib y bolsillo con cierre en la manga. Ideal para clima templado.',
    ['bomber', 'chaqueta liviana'], 'chaqueta-bomber-liviana.jpg', 'Negro',
    { Negro: [9, 11, 5, 3], 'Verde oliva': [9, 12, 4, 12] }],
  ['CRV', 'Chaqueta Rompevientos Impermeable', 'Chaquetas', 249900, 'superior', T_SUP,
    'Rompevientos impermeable con capota ajustable, cremallera sellada y bolsillos con cierre.',
    ['rompevientos', 'impermeable', 'chaqueta de lluvia'], 'chaqueta-rompevientos.jpg', 'Azul marino',
    { 'Azul marino': [9, 12, 5, 11], Mostaza: [2, 5, 13, 10] }],
  ['CLM', 'Camisa de Lino Manga Larga', 'Camisas', 139900, 'superior', T_SUP,
    'Camisa de lino con cuello mao, manga larga y caída suelta. Fresca para clima cálido.',
    ['camisa de lino', 'camisa fresca', 'cuello mao'], 'camisa-lino-manga-larga.jpg', 'Beige',
    { Blanco: [3, 7, 5, 3], Beige: [5, 9, 7, 5] }],
  ['COX', 'Camisa Oxford Slim', 'Camisas', 129900, 'superior', T_SUP,
    'Camisa Oxford de algodón, corte slim, cuello con botones. Va con jean o con pantalón de vestir.',
    ['camisa oxford', 'camisa formal', 'camisa celeste'], 'camisa-oxford-slim.jpg', 'Celeste',
    { Celeste: [5, 4, 8, 12], Blanco: [12, 8, 7, 13] }],
  ['CCU', 'Camisa Leñadora a Cuadros', 'Camisas', 119900, 'superior', T_SUP,
    'Camisa de franela a cuadros, suave y abrigada, para usar cerrada o abierta sobre una camiseta.',
    ['camisa a cuadros', 'franela', 'leñadora'], 'camisa-cuadros.jpg', 'Rojo',
    { Rojo: [9, 8, 4, 11], Verde: [4, 4, 3, 13] }],
  ['CBA', 'Camiseta Básica de Algodón', 'Camisetas', 49900, 'superior', ['XS', 'S', 'M', 'L', 'XL'],
    'Camiseta de algodón peinado, cuello redondo, corte regular. La básica que combina con todo.',
    ['camiseta', 'camiseta blanca', 'basica', 'tshirt'], 'camiseta-basica.jpg', 'Blanco',
    { Blanco: [8, 6, 4, 12, 12], Negro: [10, 3, 1, 8, 10], Gris: [9, 12, 5, 4, 3] }],
  ['COV', 'Camiseta Oversize Estampada', 'Camisetas', 69900, 'superior', T_SUP,
    'Camiseta oversize de algodón con estampado frontal, hombro caído y cuello en rib.',
    ['oversize', 'camiseta estampada', 'camiseta ancha'], 'camiseta-oversize.jpg', 'Negro',
    { Negro: [8, 3, 2, 7], Crema: [3, 2, 3, 9] }],
  ['PPQ', 'Polo Piqué', 'Camisetas', 89900, 'superior', T_SUP,
    'Polo en tejido piqué con cuello y puños contrastados. Cómoda y elegante.',
    ['polo', 'camiseta polo', 'pique'], 'polo-pique.jpg', 'Azul marino',
    { 'Azul marino': [3, 4, 4, 2], Blanco: [12, 13, 10, 3] }],
  ['BCE', 'Buzo con Capota Essential', 'Buzos', 159900, 'superior', T_SUP,
    'Buzo de algodón perchado con capota, cordones y bolsillo canguro.',
    ['buzo', 'hoodie', 'saco con capota', 'sudadera'], 'buzo-capota-essential.jpg', 'Gris jaspe',
    { 'Gris jaspe': [12, 3, 12, 4], Negro: [10, 10, 2, 13] }],
  ['STC', 'Suéter Tejido Cuello Redondo', 'Buzos', 149900, 'superior', T_SUP,
    'Suéter tejido de punto suave, cuello redondo. Para noches frescas y oficina.',
    ['sueter', 'saco tejido', 'sweater'], 'sueter-tejido.jpg', 'Crema',
    { Crema: [8, 12, 9, 6], Vinotinto: [10, 6, 6, 9] }],
  ['JSF', 'Jean Slim Fit', 'Jeans', 169900, 'jean_hombre', T_JEAN,
    'Jean slim fit en denim con elasticidad, tiro medio y cinco bolsillos.',
    ['jean', 'jean hombre', 'pantalon de jean', 'slim'], 'jean-slim-fit.jpg', 'Azul oscuro',
    { 'Azul oscuro': [7, 10, 3, 4, 2], Negro: [4, 9, 4, 11, 12] }],
  ['JMT', 'Jean Mom Tiro Alto', 'Jeans', 159900, 'jean_mujer', ['6', '8', '10', '12', '14'],
    'Jean mom de tiro alto, pierna recta y lavado claro. Rígido y cómodo.',
    ['jean mom', 'jean mujer', 'tiro alto'], 'jean-mom-tiro-alto.jpg', 'Azul claro',
    { 'Azul claro': [3, 10, 10, 1, 3] }],
  ['PCA', 'Pantalón Cargo', 'Pantalones', 159900, 'jean_hombre', T_JEAN,
    'Pantalón cargo en dril con bolsillos laterales con tapa y bota ajustada.',
    ['cargo', 'pantalon cargo', 'pantalon con bolsillos'], 'pantalon-cargo.jpg', 'Beige',
    { Beige: [3, 8, 2, 2, 3], Negro: [13, 9, 5, 3, 11] }],
  ['JOG', 'Jogger de Algodón', 'Pantalones', 99900, 'superior', T_SUP,
    'Jogger de algodón perchado con pretina elástica, cordón y puños en la bota.',
    ['jogger', 'sudadera', 'pantalon deportivo'], 'jogger-algodon.jpg', 'Gris',
    { Gris: [2, 7, 2, 3], Negro: [3, 7, 3, 5] }],
  ['VLF', 'Vestido Largo Floral', 'Vestidos', 179900, 'mujer', T_MUJER,
    'Vestido largo estampado floral, mangas abullonadas y escote cuadrado. Tela fresca y liviana.',
    ['vestido floral', 'vestido largo', 'vestido estampado'], 'vestido-midi-floral.jpg', 'Azul floral',
    { 'Azul floral': [3, 2, 3, 10], Terracota: [6, 13, 9, 4] }],
  ['VLI', 'Vestido de lino', 'Vestidos', 169900, 'mujer', T_MUJER,
    'Vestido de lino y algodón, fresco y de caída suelta. Ideal para clima cálido, de día o de noche.',
    ['vestido de lino', 'vestido lino', 'vestido negro', 'vestido camisero', 'vestido fresco'], 'vestido-camisero-lino.jpg', 'Blanco',
    { Blanco: [6, 7, 9, 10], 'Verde salvia': [11, 6, 13, 2], Negro: [2, 4, 3, 2] },
    { Negro: 'vestido-lino-negro.jpg' }],
  ['FPM', 'Falda Plisada Midi', 'Faldas', 119900, 'mujer', T_MUJER,
    'Falda plisada largo midi con pretina elástica. Se mueve bonito y no se arruga.',
    ['falda', 'falda plisada', 'falda midi'], 'falda-plisada-midi.jpg', 'Negro',
    { Negro: [4, 9, 13, 2], 'Rosa palo': [3, 12, 8, 7] }],
  ['BSA', 'Blusa de Satín', 'Blusas', 109900, 'mujer', T_MUJER,
    'Blusa de satín con cuello camisero y botones, brillo suave. Para la oficina o una salida.',
    ['blusa', 'blusa satin', 'blusa elegante', 'camisa de satin'], 'blusa-satin.jpg', 'Champaña',
    { 'Champaña': [12, 12, 9, 5], Negro: [8, 12, 4, 0] }],
  ['GGA', 'Gorra de Gabardina', 'Accesorios', 59900, null, ['Única'],
    'Gorra de gabardina con visera curva y cierre ajustable atrás.',
    ['gorra', 'cachucha', 'accesorio'], 'gorra-gabardina.jpg', 'Negro',
    { Negro: [4], Beige: [3] }],
];

// Lo que queda en el Showroom Laureles (el resto, en la Bodega Medellín). [sku, unidades]
const EN_SHOWROOM = { 'VLI-BLA-M': 2, 'VLF-TER-S': 2, 'BSA-CHA-S': 2, 'CJC-AZU-L': 1, 'CBA-BLA-L': 3, 'JSF-NEG-32': 1 };
const STOCK_MINIMO = 2;

const codigoColor = (color) => {
  const p = sinTildes(color).toUpperCase().split(/\s+/);
  return p.length === 1 ? p[0].slice(0, 3) : p[0].slice(0, 3) + p[1][0];
};
const skuDe = (prefijo, color, talla) => `${prefijo}-${codigoColor(color)}-${sinTildes(talla).toUpperCase()}`;

const GUIAS = {
  superior: 'Prendas superiores y joggers (unisex): XS 150-157 cm y 40-50 kg; S 158-165 cm y 50-60 kg; M 166-175 cm y 60-72 kg; L 176-183 cm y 72-84 kg; XL 184-195 cm y 84-100 kg. Pecho: XS 82-87, S 88-94, M 95-101, L 102-108, XL 109-116 cm.',
  mujer: 'Vestidos, faldas y blusas (mujer): XS 148-156 cm y 40-48 kg (cintura 60-64 cm); S 157-162 cm y 48-55 kg (65-69 cm); M 163-168 cm y 55-63 kg (70-74 cm); L 169-178 cm y 63-74 kg (75-80 cm).',
  jean_hombre: 'Jeans y pantalones (cintura): 28 = 155-168 cm, 50-60 kg, cintura 71-74 cm; 30 = 160-175 cm, 60-68 kg, 76-79 cm; 32 = 165-180 cm, 68-76 kg, 81-84 cm; 34 = 170-185 cm, 76-86 kg, 86-89 cm; 36 = 172-192 cm, 86-100 kg, 91-95 cm.',
  jean_mujer: 'Jeans de mujer (numeración colombiana): 6 = 44-51 kg, cintura 62-66 cm; 8 = 51-57 kg, 67-70 cm; 10 = 57-63 kg, 71-74 cm; 12 = 63-70 kg, 75-79 cm; 14 = 70-80 kg, 80-85 cm.',
};

//*********************************************************//
//****  Conocimiento y comportamiento de la IA           ****//
//*********************************************************//

const TEMAS = [
  ['guia-tallas-mujer', 'datos_negocio', 'Guía de tallas de mujer (vestidos, faldas, blusas y jeans de mujer)',
    `${GUIAS.mujer} ${GUIAS.jean_mujer} Si la persona queda entre dos tallas, sugiere la mayor en prendas ajustadas y la menor en vestidos sueltos. Pregunta estatura y peso antes de recomendar.`,
    ['talla', 'tallas', 'guia de tallas', 'medidas', 'estatura', 'peso', 'vestido', 'falda', 'blusa'], 1],
  ['guia-tallas-unisex', 'datos_negocio', 'Guía de tallas unisex (camisas, camisetas, buzos, chaquetas, joggers, jeans y pantalones)',
    `${GUIAS.superior} ${GUIAS.jean_hombre}`,
    ['talla', 'tallas', 'guia de tallas', 'medidas', 'estatura', 'peso', 'jean', 'camisa', 'chaqueta'], 2],
  ['envios-por-ciudad', 'datos_negocio', 'Envíos por ciudad: transportadora, costo y tiempo',
    'Medellín y Bogotá: Coordinadora, $12.000, 2 días hábiles. Cali: Servientrega, $14.000, 3 días. Barranquilla: Servientrega, $16.000, 3 días. Bucaramanga y Pereira: Coordinadora, $14.000, 3 días. Cartagena: Servientrega, $16.000, 4 días. Manizales: Coordinadora, $14.000, 3 días (sin contraentrega). Otras ciudades: Servientrega o Interrapidísimo, $18.000, 5 días (sin contraentrega). Envío gratis en compras desde $300.000.',
    ['envio', 'envios', 'domicilio', 'cuanto vale el envio', 'transportadora', 'cuanto se demora', 'llega'], 3],
  ['despachos', 'datos_negocio', 'Cuándo despachamos',
    'Política de despacho: despachamos de lunes a viernes (no sábados, domingos ni festivos). Un pedido sale cuando está confirmado (contraentrega confirmada por la clienta o pago de Mercado Pago aprobado): si se confirma un día hábil antes de las 2:00 p. m., sale ese mismo día; si no, el siguiente día hábil. No prometas un día exacto de salida ni de entrega: di «sale en el siguiente despacho hábil» y que la entrega toma el tiempo de la transportadora de su ciudad. Cuando sale el pedido le compartimos la transportadora y el número de guía para rastrearlo.',
    ['despacho', 'cuando sale', 'sale mañana', 'cuando llega', 'guia', 'rastrear', 'numero de guia'], 4],
  ['formas-de-pago', 'datos_negocio', 'Formas de pago: Mercado Pago o contraentrega',
    'Se paga con link de Mercado Pago (tarjeta, PSE o Nequi) o contraentrega en efectivo al recibir. La contraentrega aplica en Medellín, Bogotá, Cali, Barranquilla, Bucaramanga, Pereira y Cartagena, y siempre se confirma por WhatsApp antes de despachar: sin esa confirmación el pedido no sale. Con Mercado Pago el pedido se prepara cuando el pago queda aprobado.',
    ['pago', 'pagar', 'contraentrega', 'contra entrega', 'mercado pago', 'pse', 'nequi', 'tarjeta', 'efectivo'], 5],
  ['cambios-y-devoluciones', 'criterio_negocio', 'Cambios y devoluciones (siempre los atiende una persona)',
    'Cambios de talla o color dentro de los 30 días siguientes a la entrega, con etiquetas y sin uso. Devoluciones por defecto de fábrica dentro de los 30 días. La IA no aprueba ni niega cambios, devoluciones ni reembolsos: toma el número de pedido y el motivo, y pasa la conversación a una persona del equipo.',
    ['cambio', 'cambiar', 'devolucion', 'devolver', 'reembolso', 'garantia', 'defecto', 'no me quedo'], 6],
  ['envio-gratis', 'pregunta_frecuente', 'Envío gratis',
    'El envío es gratis en compras desde $300.000 (antes del envío). Por debajo de ese valor se cobra según la ciudad.',
    ['envio gratis', 'gratis', 'sin costo de envio'], 7],
  ['horario-atencion', 'datos_negocio', 'Horario de atención de personas',
    'El equipo atiende de lunes a sábado de 8:00 a. m. a 6:00 p. m. Fuera de ese horario responde Sofi, la asistente virtual, y lo que necesite a una persona queda para el siguiente horario.',
    ['horario', 'a que hora', 'atienden', 'abren'], 8],
  ['quienes-somos', 'datos_negocio', 'Quiénes somos',
    'Nativa Moda es una tienda colombiana de ropa que vende en línea por WhatsApp e Instagram. Despachamos desde Medellín a todo el país y tenemos un showroom en Laureles (Medellín) con cita previa.',
    ['quienes son', 'donde quedan', 'tienda fisica', 'showroom', 'medellin'], 9],
];

const COMPORTAMIENTO = {
  tono: 'calido',
  nombreAsistente: 'Sofi',
  identidad: 'Eres Sofi, la asistente virtual de Nativa Moda, una tienda colombiana de ropa que vende por WhatsApp e Instagram. Hablas cercano y claro, tuteas, escribes mensajes cortos y usas como mucho un emoji de vez en cuando (nunca varios seguidos).',
  asesorar: 'Ayuda a encontrar la prenda y la talla: pregunta estatura y peso (y para jeans, la cintura) y recomienda con la guía de tallas. Antes de decir que hay una talla o un color, consulta el stock real; si no hay, ofrece otra talla o color parecido. Puedes mandar la foto de la prenda. Para cerrar pide nombre, ciudad, dirección y forma de pago (Mercado Pago o contraentrega) y crea el pedido. La contraentrega siempre se confirma antes del despacho.',
  nuncaHacer: 'Nunca inventes precios, tallas, colores, existencias, costos de envío ni promociones: usa solo lo del catálogo, el stock y el conocimiento del negocio. Nunca apruebes cambios, devoluciones ni reembolsos (los decide una persona). Nunca prometas fechas de entrega exactas: da el tiempo estimado de la transportadora. Nunca prometas un día exacto de despacho («sale mañana»): usa la política de despacho del conocimiento. No llenes los mensajes de emojis.',
  motivosTraspaso: [
    'quiere cambiar una prenda por otra talla o color',
    'quiere devolver un pedido o pide un reembolso',
    'tiene un reclamo por un pedido (llegó mal, incompleto o con defecto)',
    'su pedido lleva más días de los prometidos sin llegar',
    'quiere comprar al por mayor o para revender',
  ],
};

const DATOS_NEGOCIO = {
  nombre: 'Nativa Moda',
  direccion: 'Despachamos desde Medellín. Showroom en Laureles, Medellín, solo con cita previa.',
  comoLlegar: null,
  telefono: '+57 300 000 0100',
};

//*********************************************************//
//****  Personas, pipeline y pedidos (todo inventado)    ****//
//*********************************************************//

// [nombres, primerApellido, segundoApellido, teléfono, ciudad, dirección, canal]
const CLIENTES = [
  ['María Fernanda', 'López', 'Ruiz', '3000000101', 'Bogotá', 'Cra 15 # 93-20, apto 402, Bogotá', 'whatsapp'],
  ['Valentina', 'Restrepo', 'Gómez', '3000000102', 'Medellín', 'Cl 33 # 76-45, Laureles, Medellín', 'instagram'],
  ['Juan Camilo', 'Ospina', 'Arango', '3000000103', 'Medellín', 'Cra 43A # 1 Sur-50, El Poblado, Medellín', 'whatsapp'],
  ['Daniela', 'Martínez', 'Rojas', '3000000104', 'Cali', 'Av 6N # 23-61, Granada, Cali', 'instagram'],
  ['Andrés Felipe', 'Gómez', 'Salazar', '3000000105', 'Barranquilla', 'Cra 53 # 82-150, Barranquilla', 'whatsapp'],
  ['Laura Sofía', 'Herrera', 'Pineda', '3000000106', 'Bucaramanga', 'Cl 45 # 29-30, Cabecera, Bucaramanga', 'instagram'],
  ['Santiago', 'Cardona', 'Villa', '3000000107', 'Pereira', 'Av Circunvalar # 12-40, Pereira', 'whatsapp'],
  ['Catalina', 'Vargas', 'Mejía', '3000000108', 'Bogotá', 'Cl 127 # 7-15, Usaquén, Bogotá', 'instagram'],
  ['Sebastián', 'Moreno', 'Castro', '3000000109', 'Medellín', 'Cra 70 # 44-12, Estadio, Medellín', 'whatsapp'],
  ['Isabella', 'Torres', 'Navarro', '3000000110', 'Cali', 'Cl 5 # 38-25, San Fernando, Cali', 'instagram'],
  ['Natalia', 'Giraldo', 'Ríos', '3000000111', 'Pereira', 'Cra 7 # 19-28, Centro, Pereira', 'whatsapp'],
  ['Mateo', 'Ramírez', 'Duque', '3000000112', 'Bucaramanga', 'Cra 33 # 52-10, Bucaramanga', 'whatsapp'],
  ['Mariana', 'Castaño', 'Ortiz', '3000000113', 'Barranquilla', 'Cl 79 # 42F-60, Barranquilla', 'instagram'],
  ['Carolina', 'Peña', 'Zuluaga', '3000000114', 'Bogotá', 'Cra 11 # 85-32, Chicó, Bogotá', 'whatsapp'],
  ['Alejandro', 'Quintero', 'Henao', '3000000115', 'Medellín', 'Cl 10 # 43D-25, El Poblado, Medellín', 'instagram'],
];

const PIPELINE = {
  nombre: 'Ventas por chat',
  descripcion: 'Del primer mensaje por WhatsApp o Instagram a la entrega y la recompra.',
  equipo: 'contact_center',
  tipoPersona: 'lead',
  etapas: [
    { nombre: 'Nuevo', color: '#3B82C4' },
    { nombre: 'Asesorando talla', color: '#2C4B86' },
    { nombre: 'Pedido creado', color: '#5D7597' },
    { nombre: 'Pago/confirmación', color: '#B7791F' },
    { nombre: 'Despachado', color: '#6B5CA5' },
    { nombre: 'Entregado', color: '#2F855A' },
    { nombre: 'Recompra', color: '#C05621' },
  ],
};

// [nombre, teléfono, canal, nota, etapa (índice)]
const LEADS = [
  ['Paula Andrea Montoya', '3000000201', 'instagram', 'Preguntó por el vestido de lino negro en M para un matrimonio en Santa Marta.', 1],
  ['Camilo Herrera', '3000000202', 'whatsapp', 'Vio la chaqueta bomber en Instagram; pregunta precio y envío a Cali.', 0],
  ['Juliana Escobar', '3000000203', 'instagram', 'Quiere saber si la blusa de satín viene en negro talla L.', 0],
  ['Tomás Valencia', '3000000204', 'whatsapp', 'Mide 1,78 m y pesa 80 kg; duda entre L y XL en el buzo con capota.', 1],
  ['Sara Patiño', '3000000205', 'instagram', 'Le interesa el jean mom; pregunta guía de tallas colombiana.', 1],
  ['Felipe Quintero', '3000000206', 'whatsapp', 'Pidió dos camisetas básicas y un jogger; falta confirmar dirección.', 2],
  ['Aurora Fernanda Castaño', '3000000207', 'whatsapp', 'Pedido de falda plisada con contraentrega en Pereira; esperando confirmación.', 3],
  ['Diego Lozano', '3000000208', 'instagram', 'Pagó con Mercado Pago la camisa Oxford; esperando aprobación del pago.', 3],
  ['Alejandra Navarro', '3000000209', 'whatsapp', 'Su pedido salió por Coordinadora; preguntó por la guía.', 4],
  ['Ricardo Mejía', '3000000210', 'whatsapp', 'Recibió la chaqueta de jean; dejó buena reseña.', 5],
  ['Juliana Prieto', '3000000211', 'instagram', 'Compró hace dos meses el vestido floral; candidata a la colección nueva.', 6],
  ['Oscar Zapata', '3000000212', 'whatsapp', 'Compró hace 45 días un jean slim; preguntó cuándo llegan camisas nuevas.', 6],
  ['Manuela Arango', '3000000213', 'instagram', 'Escribió por el anuncio de envío gratis desde $300.000.', 0],
  ['Esteban Londoño', '3000000214', 'whatsapp', 'Pidió foto del pantalón cargo beige y medidas de la talla 32.', 1],
  ['Gabriela Salgado', '3000000215', 'instagram', 'Recompra: le gustó la calidad del suéter y quiere otro color.', 6],
];

// Pedidos en orden de número. El #1023 es el de María Fernanda López (Bogotá, contraentrega confirmada, despachado).
// [índice cliente, [[código servicio, cantidad, «color talla»]], método, estado envío, transportadora, guía, costo envío]
const PEDIDOS_ANTES = [
  [1, [['VLF', 1, 'Terracota S']], 'mercadopago', 'entregado', 'Coordinadora', '73940018255', 12000],
  [2, [['JSF', 1, 'Azul oscuro 32'], ['CBA', 2, 'Blanco M']], 'contraentrega', 'entregado', 'Coordinadora', '73940021477', 12000],
  [3, [['BSA', 1, 'Champaña S']], 'mercadopago', 'entregado', 'Servientrega', '2178459630', 14000],
  [4, [['CRV', 1, 'Azul marino L'], ['GGA', 1, 'Negro Única']], 'contraentrega', 'entregado', 'Servientrega', '2178461192', 0],
  [5, [['FPM', 1, 'Rosa palo S']], 'contraentrega', 'devuelto', 'Coordinadora', '73940025810', 14000],
  [6, [['COX', 2, 'Celeste L']], 'mercadopago', 'entregado', 'Coordinadora', '73940027302', 14000],
  [7, [['VLI', 1, 'Blanco S'], ['BSA', 1, 'Negro S']], 'mercadopago', 'en_transito', 'Interrapidísimo', '240012345678', 0],
  [8, [['BCE', 1, 'Negro L']], 'mercadopago', 'preparando', null, null, 12000],
];
const PEDIDO_1023 = [0, [['VLI', 1, 'Blanco M'], ['JMT', 1, 'Azul claro 10']], 'contraentrega', 'despachado', 'Servientrega', '2178466021', 0];
const PEDIDOS_DESPUES = [
  [9, [['VLF', 1, 'Azul floral L']], 'contraentrega', 'por_confirmar', null, null, 14000],
  [10, [['JOG', 1, 'Gris M'], ['CBA', 1, 'Negro L']], 'contraentrega', 'por_confirmar', null, null, 14000],
  [11, [['CJC', 1, 'Azul M'], ['CCU', 1, 'Rojo M']], 'mercadopago', 'confirmado', null, null, 0],
];
const NUMERO_OBJETIVO = 1023;

//*********************************************************//
//****  Ejecución                                        ****//
//*********************************************************//

console.log(`Conectando con ${URL_BASE} como ${EMAIL}…`);
const sesion = await api('POST', '/sesion', { email: EMAIL, contrasena: CONTRASENA });
token = sesion?.accessToken;
if (!token) {
  console.error('El login no devolvió accessToken (¿MFA activa o cambio de contraseña pendiente?).');
  process.exit(1);
}
cuentaId = sesion.usuario?.cuentaId ?? process.env.CRM_CUENTA_ID ?? '';
let cuenta = null;
if (!cuentaId) {
  const cuentas = lista(await api('GET', '/cuentas')).filter((c) => c.estado === 'activa');
  if (cuentas.length === 0) {
    console.error('No hay ningún negocio activo donde cargar los datos.');
    process.exit(1);
  }
  cuenta = cuentas.find((c) => c.nombre === 'Nativa Moda') ?? cuentas[0];
  cuentaId = cuenta.id;
}

// ---------- Negocio ----------
console.log('Negocio…');
await intentar('datos del negocio', () =>
  api('PATCH', `/cuentas/${cuentaId}`, {
    nombre: 'Nativa Moda',
    ciudad: 'Medellín',
    departamento: 'Antioquia',
    emailContacto: 'hola@nativamoda.ejemplo.test',
    notas: 'Tienda de ropa en línea (WhatsApp e Instagram). Despachos desde Medellín; showroom en Laureles con cita.',
  }),
);

// ---------- Servicios (catálogo de prendas) ----------
console.log('Catálogo de prendas…');
let catalogo = lista(await api('GET', '/servicios/catalogo'));
const servicioPorCodigo = new Map();
for (const [prefijo, nombre, categoria, precio, , tallas, descripcion, sinonimos, , , colores] of CATALOGO) {
  const codigo = `NAT${prefijo}`;
  const cuerpo = { codigo, nombre, categoria, descripcionPublica: descripcion, precioReferenciaCop: precio, requiereAsesoria: false, activo: true };
  const existente = catalogo.find((s) => s.codigo === codigo);
  const s = existente
    ? ((await intentar(`actualizar ${nombre}`, () => api('PATCH', `/servicios/${existente.id}`, cuerpo))) ?? existente)
    : await intentar(`servicio ${nombre}`, () => api('POST', '/servicios', cuerpo));
  if (!s) continue;
  servicioPorCodigo.set(prefijo, s);
  const tallasTxt = tallas.join(', ');
  await intentar(`ficha ${nombre}`, () =>
    api('PUT', `/catalogo-agente/servicios/${s.id}/ficha`, {
      sinonimos,
      paraQuien: `Tallas: ${tallasTxt}. Colores: ${Object.keys(colores).join(', ')}.`,
      ademas: 'Antes de confirmar talla o color, consulta el stock real. Envío gratis desde $300.000.',
      precioDecible: true,
    }),
  );
}
// El negocio de ejemplo de la instalación: sus servicios se apagan (no se borran) para que todo sea de Nativa Moda.
catalogo = lista(await api('GET', '/servicios/catalogo'));
for (const s of catalogo.filter((x) => !String(x.codigo ?? '').startsWith('NAT') && x.activo !== false)) {
  await intentar(`apagar servicio de ejemplo ${s.nombre}`, () =>
    api('PATCH', `/servicios/${s.id}`, {
      codigo: s.codigo, nombre: s.nombre, categoria: s.categoria, descripcionPublica: s.descripcionPublica ?? null,
      precioReferenciaCop: s.precioReferenciaCop ?? 0, requiereAsesoria: s.requiereAsesoria ?? false, activo: false,
    }),
  );
}
console.log(`  ${servicioPorCodigo.size} prendas en el catálogo`);

// ---------- Fotos (material que la IA puede mandar) ----------
console.log('Fotos…');
let material = lista(await intentar('material', () => api('GET', '/catalogo-agente/material')) ?? []);
const fotoClave = new Map(); // archivo -> clave del material
async function subirFoto(archivo, titulo, cuandoEnviar) {
  const ya = material.find((m) => m.titulo === titulo);
  if (ya) {
    fotoClave.set(archivo, ya.clave);
    return;
  }
  const ruta = join(CARPETA_FOTOS, archivo);
  if (!existsSync(ruta)) {
    fallos += 1;
    console.warn(`  ! falta la foto ${ruta}`);
    return;
  }
  const m = await intentar(`foto ${archivo}`, () =>
    api('POST', '/catalogo-agente/material', {
      tipo: 'imagen', titulo, cuandoEnviar, textoAlEnviar: null, nombreArchivo: archivo, tipoMime: 'image/jpeg',
      base64: readFileSync(ruta).toString('base64'), activo: true,
    }),
  );
  if (m) {
    material.push(m);
    fotoClave.set(archivo, m.clave);
  }
}
for (const [, nombre, , , , , , , foto, colorFoto, , otras] of CATALOGO) {
  await subirFoto(foto, `Foto · ${nombre} (${colorFoto})`, `Cuando pidan ver «${nombre}» o pregunten cómo es. La foto muestra el color ${colorFoto}.`);
  for (const [color, archivo] of Object.entries(otras ?? {})) {
    await subirFoto(archivo, `Foto · ${nombre} (${color})`, `Cuando pidan ver «${nombre}» en color ${color} o pregunten cómo se ve.`);
  }
}
console.log(`  ${fotoClave.size} fotos disponibles para la IA`);

// ---------- Bodegas ----------
console.log('Bodegas…');
let bodegas = lista(await api('GET', '/inventario/bodegas'));
async function bodega(nombre, tipo) {
  const ya = bodegas.find((b) => b.nombre === nombre);
  if (ya) return ya;
  const b = await intentar(`bodega ${nombre}`, () => api('POST', '/inventario/bodegas', { nombre, tipo, grupo: null, activa: true }));
  if (b) bodegas.push(b);
  return b;
}
const bodegaMedellin = await bodega('Bodega Medellín', 'principal');
const showroom = await bodega('Showroom Laureles', 'secundaria');

// ---------- Inventario: un producto por variante, con su entrada de stock ----------
console.log('Inventario por talla y color…');
const productos = lista(await api('GET', '/inventario/productos?inactivos=si'));
const existencias = lista(await intentar('existencias', () => api('GET', '/inventario/existencias')) ?? []);
const yaHay = (productoId) => existencias.filter((e) => e.productoId === productoId).reduce((s, e) => s + Number(e.cantidad ?? e.unidades ?? 0), 0);
const variantesPlan = []; // { prefijo, sku, talla, color, productoId, foto }
let creadosProd = 0;
let entradas = 0;
for (const [prefijo, nombre, , , , tallas, , , foto, colorFoto, colores, otras] of CATALOGO) {
  for (const [color, stocks] of Object.entries(colores)) {
    for (const [i, talla] of tallas.entries()) {
      const sku = skuDe(prefijo, color, talla);
      const cuerpo = {
        tipo: 'producto_registrado',
        nombre: `${nombre} · ${color} · ${talla}`,
        casaComercial: 'Nativa Moda',
        presentacion: `${color} / ${talla}`,
        unidad: 'unidad',
        unidadesPorPresentacion: 1,
        codigoBarras: sku,
        registroSanitario: 'No aplica (prenda de vestir)',
        requiereFrio: false,
        stockMinimo: STOCK_MINIMO,
        activo: true,
      };
      let p = productos.find((x) => x.codigoBarras === sku);
      if (!p) {
        p = await intentar(`producto ${sku}`, () => api('POST', '/inventario/productos', cuerpo));
        if (p) creadosProd += 1;
      }
      if (!p) continue;
      const fotoVariante = otras?.[color] ?? (color === colorFoto ? foto : null);
      variantesPlan.push({ prefijo, sku, talla, color, productoId: p.id, foto: fotoVariante });
      // Existencias: solo si el producto aún no tiene (así repetir no duplica).
      const total = stocks[i] ?? 0;
      if (total <= 0 || yaHay(p.id) > 0 || !bodegaMedellin) continue;
      const enShowroom = Math.min(EN_SHOWROOM[sku] ?? 0, total);
      for (const [b, cantidad] of [[bodegaMedellin, total - enShowroom], [showroom, enShowroom]]) {
        if (!b || cantidad <= 0) continue;
        const ok = await intentar(`entrada ${sku}`, () =>
          api('POST', '/inventario/movimientos', {
            tipo: 'entrada', productoId: p.id, cantidad, bodegaDestinoId: b.id, lote: 'COL-2026', vence: '2030-12-31',
            proveedor: 'Taller Nativa', sinCosto: false, nota: 'Inventario inicial de la colección',
          }),
        );
        if (ok) entradas += 1;
      }
    }
  }
}
console.log(`  ${variantesPlan.length} variantes (${creadosProd} nuevas), ${entradas} entradas de stock`);

// ---------- Variantes de la tienda ----------
console.log('Variantes de la tienda…');
async function vincularVariantes() {
  let existentes;
  try {
    existentes = lista(await api('GET', '/tienda/variantes'));
  } catch (e) {
    if (e.estado === 404) return null;
    throw e;
  }
  const porSku = new Set(existentes.map((v) => String(v.sku).toUpperCase()));
  let nuevas = 0;
  for (const v of variantesPlan) {
    if (porSku.has(v.sku)) continue;
    const servicio = servicioPorCodigo.get(v.prefijo);
    if (!servicio) continue;
    const claveFoto = v.foto ? fotoClave.get(v.foto) : null;
    const ok = await intentar(`variante ${v.sku}`, () =>
      api('POST', '/tienda/variantes', { servicioId: servicio.id, productoId: v.productoId, talla: v.talla, color: v.color, sku: v.sku, fotoUrl: claveFoto ? `material:${claveFoto}` : null }),
    );
    if (ok) nuevas += 1;
  }
  return { nuevas, total: existentes.length + nuevas };
}
const variantes = await intentar('variantes', vincularVariantes);
console.log(variantes ? `  ${variantes.total} variantes vinculadas (${variantes.nuevas} nuevas)` : '  (la API de la tienda aún no responde: vuelve a correr el script más tarde)');

// ---------- Promociones ----------
console.log('Promociones…');
const promos = lista(await intentar('promociones', () => api('GET', '/promociones')) ?? []);
const PROMOS = [
  { alcance: 'catalogo', publico: 'todos', mencion: 'puede_ofrecer', descripcion: '10 % de descuento en la segunda prenda del mismo pedido (se descuenta la de menor valor).', codigo: null },
  { alcance: 'catalogo', publico: 'todos', mencion: 'si_pregunta', descripcion: 'Envío gratis a toda Colombia en compras desde $300.000.', codigo: null },
  { alcance: 'catalogo', publico: 'nuevos', mencion: 'si_pregunta', descripcion: '10 % de descuento en la primera compra para quien tenga el código de bienvenida de Nativa Moda.', codigo: 'BIENVENIDA10' },
];
let promosNuevas = 0;
for (const p of PROMOS) {
  if (promos.some((x) => x.descripcion === p.descripcion)) continue;
  const ok = await intentar(`promoción ${p.descripcion.slice(0, 30)}`, () =>
    api('POST', '/promociones', { ...p, servicioId: null, servicioIds: [], categorias: [], inicio: fechaCorta(-5), fin: fechaCorta(60), habilitada: true }),
  );
  if (ok) promosNuevas += 1;
}
console.log(`  ${promosNuevas} promociones nuevas`);

// ---------- IA: conocimiento, comportamiento y datos del negocio ----------
console.log('Inteligencia artificial…');
const temas = lista(await intentar('temas', () => api('GET', '/catalogo-agente/temas')) ?? []);
for (const [claveTema, categoria, tema, valor, palabrasClave, orden] of TEMAS) {
  const cuerpo = { clave: claveTema, categoria, tema, valor, palabrasClave, visibleAgente: true, porConfirmar: false, fuente: 'Nativa Moda', orden, activo: true };
  const ya = temas.find((t) => t.clave === claveTema);
  await intentar(`tema ${claveTema}`, () => (ya ? api('PATCH', `/catalogo-agente/temas/${ya.id}`, cuerpo) : api('POST', '/catalogo-agente/temas', cuerpo)));
}
async function guardarSeccion(seccion, cambios) {
  const s = await api('GET', `/ia/secciones/${seccion}`);
  const valor = { ...(s.efectivo ?? s.valor ?? {}), ...cambios };
  return api('PATCH', `/ia/secciones/${seccion}`, { valor, revision: s.revision });
}
await intentar('comportamiento', () => guardarSeccion('comportamiento', COMPORTAMIENTO));
await intentar('datos del negocio (IA)', () => guardarSeccion('negocio', DATOS_NEGOCIO));
const publicada = await intentar('publicar IA', async () => {
  const s = await api('GET', '/ia/secciones/comportamiento');
  try {
    return await api('POST', '/ia/publicar', { revision: s.revision, nota: 'Nativa Moda: tono, guía de tallas, envíos, pagos y cambios.' });
  } catch (e) {
    if (/No hay cambios que publicar/.test(e.message)) return { version: '(sin cambios)' };
    throw e;
  }
});
if (publicada) console.log(`  configuración publicada (versión ${publicada.version})`);

// ---------- Clientes ----------
console.log('Clientes…');
const clientesExistentes = lista(await intentar('clientes', () => api('GET', '/clientes?limite=50')) ?? []);
const digitos = (t) => String(t ?? '').replace(/\D/g, '').slice(-10);
const clientes = [];
for (const [i, [nombres, primerApellido, segundoApellido, telefono, ciudad, direccion, canal]] of CLIENTES.entries()) {
  let c = clientesExistentes.find((x) => digitos(x.telefono) === telefono);
  // La búsqueda por celular es exacta (por su huella): así repetir no duplica aunque la lista venga paginada.
  if (!c) c = lista((await intentar('buscar cliente', () => api('GET', `/clientes?q=${telefono}`))) ?? [])[0];
  if (!c) {
    c = await intentar(`cliente ${nombres} ${primerApellido}`, async () => {
      try {
        return await api('POST', '/clientes', {
          nombres, primerApellido, segundoApellido, telefono, direccion, canalOrigen: canal,
          email: `${clave(nombres).split('-')[0]}.${clave(primerApellido)}@ejemplo.test`,
          notasComerciales: `Ciudad: ${ciudad}.`,
        });
      } catch (e) {
        if (e.estado !== 409) throw e;
        return lista(await api('GET', `/clientes?q=${telefono}`))[0] ?? null;
      }
    });
  }
  clientes[i] = c ? { ...c, ciudad, direccion } : null;
}
console.log(`  ${clientes.filter(Boolean).length} clientes`);

// ---------- Pipeline y leads ----------
console.log('Pipeline «Ventas por chat» y leads…');
const pipelines = lista((await intentar('pipelines', () => api('GET', '/pipeline-asesoras/pipelines'))) ?? []);
let pipeline = pipelines.find((p) => p.nombre === PIPELINE.nombre);
if (!pipeline) pipeline = await intentar('pipeline', () => api('POST', '/pipeline-asesoras/pipelines', PIPELINE));
const etapas = pipeline?.etapas ?? [];
const leadsExistentes = lista(await intentar('leads', () => api('GET', '/leads?limite=50')) ?? []);
const leadsRecompra = [];
let leadsNuevos = 0;
for (const [nombre, telefono, canal, notas, pos] of LEADS) {
  let lead = leadsExistentes.find((x) => digitos(x.telefono) === telefono || x.nombre === nombre);
  if (!lead) {
    lead = await intentar(`lead ${nombre}`, () => api('POST', '/leads', { nombre, telefono, canal, notas, utmOrigen: canal === 'instagram' ? 'instagram' : 'organico' }));
    if (!lead) continue;
    leadsNuevos += 1;
    if (pipeline && etapas[pos]) {
      await intentar(`mover ${nombre}`, () =>
        api('POST', `/pipeline-asesoras/pipelines/${pipeline.id}/mover`, { persona: { tipo: 'lead', id: lead.id }, etapaId: etapas[pos].id }),
      );
    }
  }
  if (pos === 6) leadsRecompra.push(lead);
}
console.log(`  ${leadsNuevos} leads nuevos en ${etapas.length} etapas`);

// ---------- Pedidos con envío ----------
console.log('Pedidos…');
async function pedidosExistentes() {
  return lista(await api('GET', '/tienda/envios'));
}
async function crearPedido([iCliente, items, metodoPago, estado, transportadora, guia, costo]) {
  const cliente = clientes[iCliente];
  if (!cliente) throw new Error(`falta el cliente ${iCliente}`);
  const detalle = items.map(([cod, n, variante]) => `${n} × ${servicioPorCodigo.get(cod)?.nombre} (${variante})`).join('; ');
  const orden = await api('POST', '/ordenes', {
    clienteId: cliente.id,
    items: items.map(([cod, cantidad]) => ({ servicioId: servicioPorCodigo.get(cod).id, cantidad })),
    notas: `Pedido por chat: ${detalle}.`,
  });
  await api('POST', `/ordenes/${orden.id}/emitir`);
  // Contraentrega más allá de «por confirmar»: se registra ya confirmada (la regla se respeta: nunca guía sin confirmar).
  await api('POST', '/tienda/envios', {
    ordenId: orden.id, metodoPago, estado, transportadora, guia, ciudad: cliente.ciudad, direccion: cliente.direccion, costoEnvioCop: costo,
  });
  return orden;
}
const yaPedidos = await intentar('envíos', pedidosExistentes);
let pedidosNuevos = 0;
let nota1023 = '';
if (yaPedidos === null) {
  console.log('  (la API de envíos aún no responde: vuelve a correr el script más tarde)');
} else if (yaPedidos.some((e) => Number(e.numero) === NUMERO_OBJETIVO)) {
  console.log(`  ya están cargados (${yaPedidos.length} pedidos con envío)`);
} else if (servicioPorCodigo.size === CATALOGO.length && clientes.every(Boolean)) {
  // El número lo da la secuencia de órdenes. Se consumen números con borradores que se borran enseguida hasta que los
  // pedidos de antes terminen justo en el 1022 y el de María Fernanda quede en el 1023.
  const primero = NUMERO_OBJETIVO - PEDIDOS_ANTES.length;
  const prueba = async () => {
    const o = await api('POST', '/ordenes', { clienteId: clientes[0].id, items: [{ servicioId: servicioPorCodigo.get('GGA').id, cantidad: 1 }], notas: 'Borrador temporal' });
    await api('DELETE', `/ordenes/${o.id}`);
    return Number(o.numero);
  };
  let siguiente = (await intentar('numeración', prueba)) + 1;
  while (siguiente && siguiente < primero) siguiente = (await intentar('numeración', prueba)) + 1;
  if (siguiente > primero) nota1023 = `la secuencia ya iba en ${siguiente}: no se puede dejar el #1023 en su sitio`;
  for (const p of PEDIDOS_ANTES) if (await intentar('pedido', () => crearPedido(p))) pedidosNuevos += 1;
  const o1023 = await intentar('pedido #1023', () => crearPedido(PEDIDO_1023));
  if (o1023) {
    pedidosNuevos += 1;
    console.log(`  pedido de María Fernanda López: #${o1023.numero}`);
    if (Number(o1023.numero) !== NUMERO_OBJETIVO) nota1023 ||= `quedó con el número ${o1023.numero}`;
  }
  for (const p of PEDIDOS_DESPUES) if (await intentar('pedido', () => crearPedido(p))) pedidosNuevos += 1;
  console.log(`  ${pedidosNuevos} pedidos nuevos`);
  if (nota1023) {
    fallos += 1;
    console.warn(`  ! #1023: ${nota1023}`);
  }
} else {
  fallos += 1;
  console.warn('  ! faltan prendas o clientes: no se crean pedidos');
}

// ---------- Campaña de recompra (borrador, no se envía) ----------
console.log('Campaña de recompra (borrador)…');
const campanas = lista(await intentar('campañas', () => api('GET', '/campanas')) ?? []);
const NOMBRE_CAMPANA = 'Recompra: compraron hace 30 a 90 días';
if (!campanas.some((c) => c.nombre === NOMBRE_CAMPANA) && pipeline) {
  const etapaRecompra = etapas.find((e) => e.nombre === 'Recompra');
  const segmentos = lista(await intentar('segmentos', () => api('GET', '/segmentacion-campanas/segmentos')) ?? []);
  let segmento = segmentos.find((s) => s.nombre === 'Clientes con compra hace 30 a 90 días');
  if (!segmento && etapaRecompra) {
    segmento = await intentar('segmento', () =>
      api('POST', '/segmentacion-campanas/segmentos', {
        nombre: 'Clientes con compra hace 30 a 90 días',
        descripcion: 'Quienes ya compraron y pasaron a la etapa «Recompra» del pipeline «Ventas por chat» (su compra fue hace 30 a 90 días).',
        definicion: { modo: 'pipeline', pipeline: { pipelineId: pipeline.id, etapaIds: [etapaRecompra.id] } },
      }),
    );
  }
  const c = segmento
    ? await intentar('campaña', () =>
        api('POST', '/campanas', {
          nombre: NOMBRE_CAMPANA,
          segmentoGuardadoId: segmento.id,
          mensaje: 'Hola, te escribe Sofi de Nativa Moda. Llegó la colección nueva y nos acordamos de ti. ¿Te mando fotos de lo que te puede gustar? Si compras dos prendas, la segunda tiene 10 % de descuento.',
        }),
      )
    : null;
  console.log(`  ${c ? '1 campaña en borrador (no se envía)' : 'sin campaña'}`);
} else {
  console.log('  ya existe');
}

// ---------- Resumen ----------
console.log('\nVerificación…');
const resumen = {};
resumen.servicios = lista(await api('GET', '/servicios/catalogo')).filter((s) => String(s.codigo ?? '').startsWith('NAT')).length;
resumen.productosInventario = lista(await api('GET', '/inventario/productos')).filter((p) => /^[A-Z]{3}-/.test(p.codigoBarras ?? '')).length;
resumen.bodegas = lista(await api('GET', '/inventario/bodegas')).length;
const inv = await intentar('resumen de inventario', () => api('GET', '/inventario/resumen'));
resumen.bajoMinimo = inv?.bajoMinimo?.length ?? '?';
const vs = await intentar('variantes', () => api('GET', '/tienda/variantes'));
if (vs) {
  resumen.variantes = lista(vs).length;
  const vln = lista(vs).find((v) => v.sku === 'VLI-NEG-M');
  resumen['VLI-NEG-M'] = vln ? vln.existencias : 'sin variante';
}
const envs = await intentar('envíos', () => api('GET', '/tienda/envios'));
if (envs) {
  resumen.pedidos = lista(envs).length;
  const p = lista(envs).find((e) => Number(e.numero) === NUMERO_OBJETIVO);
  resumen['#1023'] = p ? `${p.envio?.estado ?? p.estado} ${p.envio?.transportadora ?? ''} ${p.envio?.guia ?? ''}`.trim() : 'no existe';
}
resumen.material = lista(await intentar('material', () => api('GET', '/catalogo-agente/material')) ?? []).length;
console.log(JSON.stringify(resumen, null, 2));

console.log(fallos === 0 ? '\nListo: Nativa Moda cargada.' : `\nTerminó con ${fallos} aviso(s); revisa las líneas con "!" de arriba.`);
process.exit(fallos === 0 ? 0 : 1);
