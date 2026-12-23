/** Several parts of a page that ask for the same thing at the same moment get the answer of one request. */
export function sharedRequest<A extends string, T>(load: (key: A) => Promise<T>) {
  const running = new Map<A, Promise<T>>();
  return (key: A): Promise<T> => {
    const now = running.get(key);
    if (now) return now;
    const request = load(key).finally(() => running.delete(key));
    running.set(key, request);
    return request;
  };
}
