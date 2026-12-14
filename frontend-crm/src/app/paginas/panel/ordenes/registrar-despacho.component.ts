import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { IconoComponent } from '../../../core/shared/components/icono/icono.component';
import { esErrorApi } from '../../../core/shared/services/api.service';
import { NotificadorService } from '../../../core/shared/services/notificador.service';
import { TiendaService, type PedidoEnvioVista } from '../../../core/shared/services/tienda.service';

/** Las transportadoras habituales en Colombia; se puede escribir otra. */
export const TRANSPORTADORAS = ['Servientrega', 'Coordinadora', 'Interrapidísimo', 'Envía', 'TCC', 'Deprisa'];

/**
 * «Registrar despacho»: transportadora y número de guía de un pedido. Una contraentrega sin confirmar no se despacha
 * (lo bloquea la API); el diálogo lo advierte antes y, si la API lo rechaza, muestra su explicación aquí mismo, junto
 * con «Confirmar contraentrega» para resolverlo sin salir.
 */
@Component({
  selector: 'app-registrar-despacho',
  standalone: true,
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatProgressSpinnerModule, TranslateModule, IconoComponent],
  template: `
    <h2 mat-dialog-title class="titulo">{{ 'ENVIOS.DESPACHO.TITULO' | translate: { n: pedido.numero } }}</h2>

    <mat-dialog-content>
      <form class="formulario" id="formulario-despacho" novalidate (submit)="$event.preventDefault(); guardar()">
        <p class="resumen">
          <span class="resumen__cliente">{{ pedido.cliente }}</span>
          @if (pedido.envio.ciudad) {
            <span class="resumen__dato">{{ 'ENVIOS.DESPACHO.HACIA' | translate: { ciudad: pedido.envio.ciudad } }}</span>
          }
        </p>

        @if (sinConfirmar()) {
          <div class="aviso" role="note" data-aviso-sin-confirmar>
            <app-icono nombre="alerta" [tamanoIcono]="18" />
            <div class="aviso__cuerpo">
              <span [attr.role]="error() ? 'alert' : null" data-texto-sin-confirmar>{{ error() || ('ENVIOS.DESPACHO.SIN_CONFIRMAR' | translate) }}</span>
              <button matButton="outlined" type="button" class="aviso__accion" [disabled]="confirmando()" (click)="confirmar()" data-confirmar-en-despacho>
                {{ 'ENVIOS.CONFIRMAR' | translate }}
              </button>
            </div>
          </div>
        }

        @if (error() && !sinConfirmar()) {
          <p class="formulario__error" role="alert" data-error-despacho>
            <app-icono nombre="alerta" [tamanoIcono]="18" />
            <span>{{ error() }}</span>
          </p>
        }

        <div class="campo">
          <label class="campo__etiqueta" for="despacho-transportadora">{{ 'ENVIOS.TRANSPORTADORA' | translate }}</label>
          <div class="campo__caja">
            <input
              id="despacho-transportadora"
              class="campo__control"
              name="transportadora"
              list="despacho-transportadoras"
              maxlength="60"
              autocomplete="off"
              [ngModel]="transportadora()"
              (ngModelChange)="transportadora.set($event)"
              data-campo-transportadora
            />
          </div>
          <datalist id="despacho-transportadoras">
            @for (t of transportadoras; track t) {
              <option [value]="t"></option>
            }
          </datalist>
        </div>

        <div class="campo">
          <label class="campo__etiqueta" for="despacho-guia">{{ 'ENVIOS.GUIA' | translate }}</label>
          <div class="campo__caja">
            <input
              id="despacho-guia"
              class="campo__control crm-cifra"
              name="guia"
              maxlength="60"
              autocomplete="off"
              spellcheck="false"
              [ngModel]="guia()"
              (ngModelChange)="guia.set($event)"
              data-campo-guia
            />
          </div>
          <p class="campo__pista">{{ 'ENVIOS.DESPACHO.PISTA_GUIA' | translate }}</p>
        </div>
      </form>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button matButton type="button" (click)="cerrar()">{{ 'APP.CANCELAR' | translate }}</button>
      <button matButton="filled" type="submit" form="formulario-despacho" data-guardar-despacho [disabled]="guardando() || !listo()">
        @if (guardando()) {
          <mat-spinner diameter="18" />
        }
        <span>{{ 'ENVIOS.REGISTRAR_DESPACHO' | translate }}</span>
      </button>
    </mat-dialog-actions>
  `,
  styleUrls: ['../clientes/formulario-cliente.component.scss', './registrar-despacho.component.scss'],
})
export class RegistrarDespachoComponent {
  private tienda = inject(TiendaService);
  private notificador = inject(NotificadorService);
  private traductor = inject(TranslateService);
  private referencia = inject(MatDialogRef<RegistrarDespachoComponent, boolean>);
  readonly pedido = inject<PedidoEnvioVista>(MAT_DIALOG_DATA);

  readonly transportadoras = TRANSPORTADORAS;
  readonly transportadora = signal(this.pedido.envio.transportadora ?? '');
  readonly guia = signal(this.pedido.envio.guia ?? '');
  readonly guardando = signal(false);
  readonly confirmando = signal(false);
  readonly error = signal<string | null>(null);
  /** Se confirmó desde aquí: el pedido cambió aunque luego se cancele el despacho. */
  private cambio = false;
  private readonly confirmado = signal(false);

  readonly sinConfirmar = computed(
    () => !this.confirmado() && this.pedido.envio.metodoPago === 'contraentrega' && this.pedido.envio.estado === 'por_confirmar',
  );
  readonly listo = computed(() => this.transportadora().trim().length > 0 && this.guia().trim().length > 0);

  confirmar(): void {
    this.confirmando.set(true);
    this.tienda.confirmar(this.pedido.ordenId).subscribe({
      next: () => {
        this.confirmando.set(false);
        this.confirmado.set(true);
        this.cambio = true;
        this.error.set(null);
        this.notificador.exito(this.txt('ENVIOS.CONFIRMADA', { n: this.pedido.numero }));
      },
      error: (fallo: unknown) => {
        this.confirmando.set(false);
        this.error.set(this.mensaje(fallo));
      },
    });
  }

  guardar(): void {
    if (!this.listo() || this.guardando()) return;
    this.guardando.set(true);
    this.error.set(null);
    this.tienda
      .cambiar(this.pedido.ordenId, { estado: 'despachado', transportadora: this.transportadora().trim(), guia: this.guia().trim() })
      .subscribe({
        next: () => {
          this.guardando.set(false);
          this.notificador.exito(this.txt('ENVIOS.DESPACHADO', { n: this.pedido.numero }));
          this.referencia.close(true);
        },
        error: (fallo: unknown) => {
          this.guardando.set(false);
          this.error.set(this.mensaje(fallo));
        },
      });
  }

  cerrar(): void {
    this.referencia.close(this.cambio);
  }

  /** La explicación de la API tal cual; si ni respondió, un texto propio. */
  private mensaje(fallo: unknown): string {
    return esErrorApi(fallo) && fallo.mensaje ? fallo.mensaje : this.txt('ENVIOS.DESPACHO.SIN_RESPUESTA');
  }

  private txt(clave: string, params?: Record<string, unknown>): string {
    return String(this.traductor.instant(clave, params));
  }
}
