let tasaEnCache = 883.3963;
let ultimaConsultaExitosa = 0;
let ultimoIntentoFallido = 0;

const TTL_EXITO_MS = 5 * 60 * 1000; // 5 minutos cuando la API responde bien
const TTL_REINTENTO_ERROR_MS = 30 * 1000; // 30 segundos si hubo fallo de red

/**
 * Obtiene la tasa oficial del BCV vigente para HOY en Venezuela (America/Caracas).
 * Solo extiende el caché de 5 minutos cuando la consulta se completa con éxito.
 */
export default async function getDolarTasa(): Promise<number> {
  const ahora = Date.now();
  if (ultimaConsultaExitosa > 0 && ahora - ultimaConsultaExitosa < TTL_EXITO_MS) {
    return tasaEnCache;
  }
  if (ultimoIntentoFallido > 0 && ahora - ultimoIntentoFallido < TTL_REINTENTO_ERROR_MS) {
    return tasaEnCache;
  }

  try {
    const hoyCaracas = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Caracas',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const histRes = await fetch('https://ve.dolarapi.com/v1/historicos/dolares/oficial', {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });

    if (histRes.ok) {
      const historial = await histRes.json();
      if (Array.isArray(historial) && historial.length > 0) {
        const vigentesHoy = historial
          .filter((item: any) => typeof item.fecha === 'string' && item.fecha <= hoyCaracas)
          .sort((a: any, b: any) => a.fecha.localeCompare(b.fecha));

        if (vigentesHoy.length > 0) {
          const tasaActual = Number(vigentesHoy[vigentesHoy.length - 1].promedio);
          if (tasaActual > 0) {
            tasaEnCache = tasaActual;
            ultimaConsultaExitosa = Date.now();
            return tasaEnCache;
          }
        }
      }
    }

    const resDirecta = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });

    if (resDirecta.ok) {
      const data = await resDirecta.json();
      const promedio = Number(data?.promedio);
      if (promedio > 0) {
        tasaEnCache = promedio;
        ultimaConsultaExitosa = Date.now();
        return tasaEnCache;
      }
    }

    ultimoIntentoFallido = Date.now();
    return tasaEnCache;
  } catch (error) {
    ultimoIntentoFallido = Date.now();
    console.error('Error al obtener la tasa BCV:', error);
    return tasaEnCache;
  }
}
