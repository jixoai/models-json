import { useCallback, useEffect, useRef, useState } from "react";

export interface AsyncState<T> {
  status: "loading" | "error" | "success";
  data: T | null;
  error: Error | null;
}

export function useAsyncData<T>(
  loader: () => Promise<T>,
  deps: ReadonlyArray<unknown>,
  initialData?: T,
): AsyncState<T> & { retry: () => void } {
  const initialKeyRef = useRef<string | null>(
    initialData !== undefined ? JSON.stringify(deps) : null,
  );
  const [state, setState] = useState<AsyncState<T>>(() =>
    initialData !== undefined
      ? { status: "success", data: initialData, error: null }
      : { status: "loading", data: null, error: null },
  );
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    const key = JSON.stringify(deps);
    if (initialKeyRef.current === key && nonce === 0) {
      return undefined;
    }
    initialKeyRef.current = null;
    let active = true;
    setState({ status: "loading", data: null, error: null });
    loaderRef.current().then(
      (data) => {
        if (active) setState({ status: "success", data, error: null });
      },
      (error: unknown) => {
        if (active) {
          setState({
            status: "error",
            data: null,
            error: error instanceof Error ? error : new Error(String(error)),
          });
        }
      },
    );
    return () => {
      active = false;
    };
    // The caller owns the dependency list; loaderRef keeps the latest closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce]);

  const retry = useCallback(() => setNonce((value) => value + 1), []);
  return { ...state, retry };
}
