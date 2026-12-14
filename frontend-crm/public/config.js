// Configuración de ejecución del panel: se puede editar sin recompilar (en Docker, montar este archivo).
// zonaHoraria: nombre IANA de la zona en la que el negocio muestra fechas y horas. Debe coincidir con ZONA_HORARIA de la API.
// perfilPanel: el sector del negocio (ver core/config/perfil-panel.ts); oculta y renombra módulos del menú. Vacío = panel completo.
window.BIZZ_CONFIG = { zonaHoraria: 'America/Bogota', perfilPanel: 'tienda_ropa' };
