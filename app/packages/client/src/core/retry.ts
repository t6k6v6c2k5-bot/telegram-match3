// Часть игры не загрузилась — три повтора с растущей паузой, затем ошибка наверх (экран «Повторить»).
export const PART_RETRIES = 3;

export async function loadPart<T>(load: () => Promise<T>, pauseMs = 300, retries = PART_RETRIES): Promise<T> {
  let last: unknown = null;
  for (let i = 0; i <= retries; i++) {
    try {
      return await load();
    } catch (e) {
      last = e;
      if (i < retries) await new Promise((r) => setTimeout(r, pauseMs * (i + 1)));
    }
  }
  throw last;
}
