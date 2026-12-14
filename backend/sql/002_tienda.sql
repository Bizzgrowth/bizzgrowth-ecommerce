-- 002: módulo «Tienda» (venta por chat de productos con talla y color).
-- Cada variante une un producto del catálogo (servicio) con su producto de inventario (las existencias y el mínimo).
-- Cada pedido es una orden (ordenes_servicio) con su envío; la contraentrega no se despacha sin confirmar.

CREATE TABLE IF NOT EXISTS public.tienda_variantes (
    id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    cuenta_id uuid NOT NULL REFERENCES public.cuentas(id) ON DELETE CASCADE,
    servicio_id uuid NOT NULL REFERENCES public.servicios(id) ON DELETE CASCADE,
    producto_id uuid NOT NULL UNIQUE REFERENCES public.inventario_productos(id) ON DELETE CASCADE,
    talla text NOT NULL CHECK (length(btrim(talla)) BETWEEN 1 AND 20),
    color text NOT NULL CHECK (length(btrim(color)) BETWEEN 1 AND 40),
    sku text NOT NULL CHECK (length(btrim(sku)) BETWEEN 1 AND 60),
    foto_url text CHECK (foto_url IS NULL OR length(foto_url) <= 500),
    activo boolean DEFAULT true NOT NULL,
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    UNIQUE (cuenta_id, sku)
);

CREATE INDEX IF NOT EXISTS tienda_variantes_servicio_idx ON public.tienda_variantes (cuenta_id, servicio_id);

CREATE TABLE IF NOT EXISTS public.tienda_envios (
    orden_id uuid NOT NULL PRIMARY KEY REFERENCES public.ordenes_servicio(id) ON DELETE CASCADE,
    cuenta_id uuid NOT NULL REFERENCES public.cuentas(id) ON DELETE CASCADE,
    metodo_pago text NOT NULL CHECK (metodo_pago IN ('mercadopago', 'contraentrega')),
    estado text DEFAULT 'por_confirmar' NOT NULL
      CHECK (estado IN ('por_confirmar', 'confirmado', 'preparando', 'despachado', 'en_transito', 'entregado', 'devuelto', 'cancelado')),
    transportadora text CHECK (transportadora IS NULL OR length(transportadora) <= 60),
    guia text CHECK (guia IS NULL OR length(guia) <= 60),
    ciudad text CHECK (ciudad IS NULL OR length(ciudad) <= 80),
    -- Cifrada con CIFRADO_CLAVE, como la dirección de los clientes.
    direccion_cifrado text,
    costo_envio_cop integer DEFAULT 0 NOT NULL CHECK (costo_envio_cop >= 0),
    origen text DEFAULT 'panel' NOT NULL CHECK (origen IN ('chat', 'panel')),
    confirmado_en timestamp with time zone,
    -- Quién confirmó: 'cliente' (por el chat), 'pago' (Mercado Pago validado) o el id de la persona del equipo.
    confirmado_por text CHECK (confirmado_por IS NULL OR length(confirmado_por) <= 60),
    despachado_en timestamp with time zone,
    entregado_en timestamp with time zone,
    conversacion_id text CHECK (conversacion_id IS NULL OR length(conversacion_id) <= 60),
    creado_en timestamp with time zone DEFAULT now() NOT NULL,
    actualizado_en timestamp with time zone DEFAULT now() NOT NULL,
    -- La regla de la contraentrega también en la base: sin confirmar no hay guía ni despacho.
    CONSTRAINT tienda_envios_contraentrega_confirmada CHECK (
      metodo_pago <> 'contraentrega'
      OR confirmado_en IS NOT NULL
      OR (estado IN ('por_confirmar', 'cancelado') AND guia IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS tienda_envios_estado_idx ON public.tienda_envios (cuenta_id, estado);

-- Los pedidos se numeran desde 1000 (#1023…), sin bajar si ya iba más alto.
SELECT setval('public.ordenes_servicio_numero_seq',
              GREATEST(999, (SELECT coalesce(max(numero), 0) FROM public.ordenes_servicio)),
              true);
