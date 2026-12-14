import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { perfilPanel } from '../../../config/perfil-panel';

/**
 * Logotipo del CRM: isotipo (tres barras ascendentes sobre baldosa azul de la marca) y, opcional,
 * el nombre. Va inline como SVG para que herede el color del contexto y no
 * dependa de ninguna descarga externa.
 *
 * El texto se ajusta desde fuera con variables CSS (heredan a través del
 * encapsulamiento): --logotipo-espacio, --logotipo-nombre, --logotipo-sufijo,
 * --logotipo-sufijo-color y --logotipo-sufijo-opacidad. Sin ellas se ve como
 * siempre (sidebar y restablecer).
 */
@Component({
  selector: 'app-logotipo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="logotipo" [class.logotipo--compacto]="!conTexto">
      <svg
        class="logotipo__marca"
        [style.width.px]="tamano"
        [style.height.px]="tamano"
        viewBox="0 0 48 48"
        role="img"
        [attr.aria-label]="marca?.nombre ?? 'Bizzgrowth CRM'"
      >
        @if (marca; as m) {
          <!-- La marca del negocio (perfil de sector en config.js): su inicial sobre una baldosa sobria. -->
          <rect width="48" height="48" rx="12" [attr.fill]="m.color" />
          <text x="24" y="33.5" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="27" font-weight="700" fill="#ffffff">{{ m.inicial }}</text>
        } @else {
          <rect width="48" height="48" rx="12" fill="#6d28d9" />
          <rect x="11" y="26" width="7" height="11" rx="2.5" fill="#ffffff" fill-opacity="0.7" />
          <rect x="20.5" y="19" width="7" height="18" rx="2.5" fill="#ffffff" fill-opacity="0.85" />
          <rect x="30" y="11" width="7" height="26" rx="2.5" fill="#ffffff" />
        }
      </svg>
      @if (conTexto) {
        <span class="logotipo__texto">
          <span class="logotipo__nombre">{{ marca?.nombre ?? 'Bizzgrowth' }}</span>
          <span class="logotipo__sufijo">{{ marca?.sufijo ?? 'CRM' }}</span>
        </span>
      }
    </span>
  `,
  styles: [
    `
      .logotipo {
        display: inline-flex;
        align-items: center;
        gap: var(--logotipo-espacio, 0.625rem);
        color: inherit;
      }
      .logotipo__marca {
        flex: none;
      }
      .logotipo__texto {
        display: flex;
        flex-direction: column;
        line-height: 1.15;
        min-width: 0;
      }
      .logotipo__nombre {
        font-size: var(--logotipo-nombre, 0.9375rem);
        font-weight: 700;
        letter-spacing: 0.01em;
        white-space: nowrap;
      }
      .logotipo__sufijo {
        font-size: var(--logotipo-sufijo, 0.6875rem);
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--logotipo-sufijo-color, inherit);
        opacity: var(--logotipo-sufijo-opacidad, 0.72);
        white-space: nowrap;
      }
    `,
  ],
})
export class LogotipoComponent {
  /** La marca del negocio si el perfil de sector la trae; sin ella, la del producto. */
  readonly marca = perfilPanel()?.marca ?? null;
  /** Lado del isotipo en píxeles. */
  @Input() tamano = 32;
  /** Muestra el nombre junto al isotipo (se oculta en el sidebar plegado). */
  @Input() conTexto = true;
}
