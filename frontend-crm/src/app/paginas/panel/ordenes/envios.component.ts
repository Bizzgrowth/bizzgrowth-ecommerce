import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BadgeEstadoComponent } from '../../../core/shared/components/badge-estado/badge-estado.component';
import { AparecerDirective } from '../../../core/shared/components/cargando-marca/aparecer.directive';
import { CargandoMarcaComponent } from '../../../core/shared/components/cargando-marca/cargando-marca.component';
import { ConfirmarDialogComponent } from '../../../core/shared/components/confirmar-dialog/confirmar-dialog.component';
import { EstadoVacioComponent } from '../../../core/shared/components/estado-vacio/estado-vacio.component';
import { AlmacenDatos } from '../../../core/shared/datos/almacen-datos.service';
import { recurso } from '../../../core/shared/datos/recurso';
import { NotificadorService } from '../../../core/shared/services/notificador.service';
import { SesionService, puedeEscribir } from '../../../core/shared/services/sesion.service';
import { TiendaService, type EstadoEnvio, type PedidoEnvioVista } from '../../../core/shared/services/tienda.service';
import { fechaNegocio, horaNegocio, pesos } from '../../../core/shared/utilidades/formato';
import { RegistrarDespachoComponent } from './registrar-despacho.component';

type Tono = 'neutro' | 'info' | 'exito' | 'aviso' | 'error';

export const TONO_ENVIO: Record<EstadoEnvio, Tono> = {
  por_confirmar: 'aviso',
  confirmado: 'info',
  preparando: 'info',
  despachado: 'info',
  en_transito: 'info',
  entregado: 'exito',
  devuelto: 'error',
  cancelado: 'neutro',
};

/** Los filtros, en el orden en que avanza un pedido. */
const FILTROS: (EstadoEnvio | 'todos')[] = ['todos', 'por_confirmar', 'confirmado', 'preparando', 'despachado', 'en_transito', 'entregado', 'devuelto', 'cancelado'];

/** Estados en los que el pedido todavía no ha salido: se puede registrar el despacho. */
const ANTES_DE_SALIR: EstadoEnvio[] = ['por_confirmar', 'confirmado', 'preparando'];

/**
 * «Envíos» (vista de Órdenes, extensión «tienda»): cada pedido con su forma de pago, el estado del envío, la
 * transportadora, la guía y la ciudad. Desde aquí el equipo confirma una contraentrega, registra el despacho y marca
 * lo entregado. La lista se pide entera y se filtra aquí, para que cada filtro diga cuántos pedidos tiene.
 */
@Component({
  selector: 'app-envios',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule, TranslateModule, BadgeEstadoComponent, CargandoMarcaComponent, EstadoVacioComponent, AparecerDirective],
  templateUrl: './envios.component.html',
  styleUrl: './envios.component.scss',
})
export class EnviosComponent {
  private tienda = inject(TiendaService);
  private dialogo = inject(MatDialog);
  private notificador = inject(NotificadorService);
  private sesion = inject(SesionService);
  private traductor = inject(TranslateService);
  private almacen = inject(AlmacenDatos);

  /** Confirmar y despachar mueven mercancía: la API pide además el permiso de Inventario. */
  readonly puedeGestionar = puedeEscribir(this.sesion, 'orden:leer') && puedeEscribir(this.sesion, 'inventario:gestionar');
  readonly filtro = signal<EstadoEnvio | 'todos'>('todos');
  /** El pedido con una acción en curso: sus botones se apagan hasta que responda la API. */
  readonly ocupado = signal<string | null>(null);

  /** Invalidar `ordenes` (al emitir, abonar o despachar) también refresca esta lista. */
  readonly lectura = recurso('ordenes:envios', () => this.tienda.envios());
  readonly pedidos = computed(() => this.lectura.datos() ?? []);

  readonly filtros = computed(() => {
    const todos = this.pedidos();
    return FILTROS.map(valor => ({
      valor,
      cuenta: valor === 'todos' ? todos.length : todos.filter(p => p.envio.estado === valor).length,
    })).filter(f => f.valor === 'todos' || f.cuenta > 0 || f.valor === 'por_confirmar' || f.valor === this.filtro());
  });

  readonly visibles = computed(() => {
    const f = this.filtro();
    return f === 'todos' ? this.pedidos() : this.pedidos().filter(p => p.envio.estado === f);
  });

  etiquetaEstado(estado: EstadoEnvio | 'todos'): string {
    return this.txt(`ENVIOS.ESTADOS.${estado.toUpperCase()}`);
  }

  tono(estado: EstadoEnvio): Tono {
    return TONO_ENVIO[estado] ?? 'neutro';
  }

  pago(pedido: PedidoEnvioVista): string {
    return this.txt(pedido.envio.metodoPago === 'mercadopago' ? 'ENVIOS.PAGO_MP' : 'ENVIOS.PAGO_CONTRAENTREGA');
  }

  monto(valor: number | null): string {
    return valor === null ? '—' : pesos(valor);
  }

  fecha(iso: string | null): string {
    return iso ? fechaNegocio(iso) : '';
  }

  horaLista(): string {
    const fecha = this.lectura.actualizadoEn();
    return fecha ? horaNegocio(fecha.toISOString()) : '';
  }

  porConfirmar(p: PedidoEnvioVista): boolean {
    return p.envio.metodoPago === 'contraentrega' && p.envio.estado === 'por_confirmar';
  }

  puedeDespachar(p: PedidoEnvioVista): boolean {
    return ANTES_DE_SALIR.includes(p.envio.estado);
  }

  enCamino(p: PedidoEnvioVista): boolean {
    return p.envio.estado === 'despachado' || p.envio.estado === 'en_transito';
  }

  private invalidar(): void {
    this.almacen.invalidar('ordenes', 'ejecutivo');
  }

  /** La contraentrega se confirma con el cliente antes de despachar: se pregunta para que no se haga por descuido. */
  confirmar(p: PedidoEnvioVista): void {
    this.dialogo
      .open(ConfirmarDialogComponent, {
        data: {
          titulo: this.txt('ENVIOS.CONFIRMAR_TITULO'),
          mensaje: this.txt('ENVIOS.CONFIRMAR_MENSAJE'),
          detalle: `${this.txt('ENVIOS.PEDIDO', { n: p.numero })} · ${p.cliente} · ${this.monto(p.totalCop)}`,
          textoConfirmar: this.txt('ENVIOS.CONFIRMAR'),
        },
        width: '30rem',
        maxWidth: '94vw',
      })
      .afterClosed()
      .subscribe(si => {
        if (!si) return;
        this.ocupado.set(p.ordenId);
        this.tienda.confirmar(p.ordenId).subscribe({
          next: () => {
            this.ocupado.set(null);
            this.notificador.exito(this.txt('ENVIOS.CONFIRMADA', { n: p.numero }));
            this.invalidar();
          },
          error: (fallo: unknown) => {
            this.ocupado.set(null);
            this.notificador.error(fallo);
          },
        });
      });
  }

  despachar(p: PedidoEnvioVista): void {
    this.dialogo
      .open(RegistrarDespachoComponent, { data: p, width: '30rem', maxWidth: '96vw', autoFocus: 'first-tabbable' })
      .afterClosed()
      .subscribe(cambio => {
        if (cambio) this.invalidar();
      });
  }

  entregado(p: PedidoEnvioVista): void {
    this.ocupado.set(p.ordenId);
    this.tienda.cambiar(p.ordenId, { estado: 'entregado' }).subscribe({
      next: () => {
        this.ocupado.set(null);
        this.notificador.exito(this.txt('ENVIOS.ENTREGADO_OK', { n: p.numero }));
        this.invalidar();
      },
      error: (fallo: unknown) => {
        this.ocupado.set(null);
        this.notificador.error(fallo);
      },
    });
  }

  private txt(clave: string, params?: Record<string, unknown>): string {
    return String(this.traductor.instant(clave, params));
  }
}
