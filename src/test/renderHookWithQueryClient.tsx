import { useEffect, type PropsWithChildren } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, type RenderHookOptions } from "@testing-library/react";

/** Match the application provider while isolating cache and pending work per mount. */
export function renderHookWithQueryClient<Result, Props>(
  callback: (initialProps: Props) => Result,
  options?: Omit<RenderHookOptions<Props>, "wrapper">,
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  function Wrapper({ children }: PropsWithChildren) {
    useEffect(() => () => client.clear(), []);
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return renderHook(callback, { ...options, wrapper: Wrapper });
}
