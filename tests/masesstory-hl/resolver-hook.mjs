// Hook de resolución: si un import relativo sin extensión no existe, prueba con '.ts'.
export async function resolve(especificador, contexto, siguiente) {
  try {
    return await siguiente(especificador, contexto);
  } catch (e) {
    if (e?.code === 'ERR_MODULE_NOT_FOUND' && /^\.{1,2}\//.test(especificador) && !/\.[cm]?[jt]s$/.test(especificador)) {
      return siguiente(especificador + '.ts', contexto);
    }
    throw e;
  }
}
