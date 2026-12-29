/** A temporary upstream failure is safe to retry from the saved checkpoint. */
export class ListenBrainzTemporaryError extends Error {
  readonly retryAfterMs: number;

  constructor(message: string, retryAfterMs = 30_000) {
    super(message);
    this.name = "ListenBrainzTemporaryError";
    this.retryAfterMs = retryAfterMs;
  }
}

export async function readListenBrainzJson<T>(response: Response): Promise<T> {
  if (response.status === 404) throw new Error("Usuário não encontrado no ListenBrainz.");
  if (response.status === 429 || response.status >= 500) {
    const seconds = Number(response.headers.get("retry-after"));
    const delay = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1_000, 300_000) : 30_000;
    throw new ListenBrainzTemporaryError("O ListenBrainz está temporariamente indisponível. O Odyssey tentará novamente sem perder o progresso.", delay);
  }
  if (!response.ok) throw new Error("Não foi possível consultar o ListenBrainz agora.");

  // ListenBrainz's gateway may return a browser verification page with HTTP
  // 200. Never interpret it as an empty history or advance the checkpoint.
  const contentType = response.headers.get("content-type") ?? "";
  if (!/\bapplication\/(?:[\w.+-]+\+)?json\b/i.test(contentType)) {
    throw new ListenBrainzTemporaryError("O ListenBrainz solicitou uma verificação temporária. O Odyssey aguardará antes de tentar novamente.");
  }
  try {
    return await response.json() as T;
  } catch {
    throw new ListenBrainzTemporaryError("O ListenBrainz enviou uma resposta incompleta. O Odyssey tentará novamente.");
  }
}
