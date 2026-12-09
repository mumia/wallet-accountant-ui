import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";

import { shouldRetryRead, shouldRetryWrite } from "../api/retry";

export interface QueryClientOptions {
  /**
   * Called with every read's and write's failure, after its retries, as well
   * as the screen's own handling (src/app/api-errors.ts).
   */
  onApiError?: (error: unknown) => void;
}

/** Freshness, retries and app-wide failures for every read and write (spec, "Talking to the API"). */
export function createQueryClient({ onApiError }: QueryClientOptions = {}): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError: (error) => onApiError?.(error) }),
    mutationCache: new MutationCache({ onError: (error) => onApiError?.(error) }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        retry: shouldRetryRead,
      },
      mutations: {
        retry: shouldRetryWrite,
      },
    },
  });
}
