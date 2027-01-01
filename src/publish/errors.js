export const publishError = (code, message) => Object.assign(new Error(message), { code });
/** Depois de enviar o pedido final não se sabe se a rede publicou: nunca reenviar sozinho. */
export const uncertain = error => Object.assign(error, { uncertain: true });
