import { perfilPanel } from './app/core/config/perfil-panel';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';

bootstrapApplication(AppComponent, appConfig).catch((err) =>
  console.error(err)
);

// La pestaña del navegador con la marca del negocio si el perfil de sector la trae (config.js).
const marcaNegocio = perfilPanel()?.marca?.nombre;
if (marcaNegocio) document.title = marcaNegocio;
