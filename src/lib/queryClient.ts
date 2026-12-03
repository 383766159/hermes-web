import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 25_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error: any) => {
        const status = error?.status;
        if (status === 401 || status === 403 || status === 404 || status === 422) return false;
        return failureCount < 1;
      },
    },
    mutations: {
      retry: false,
    },
  },
});
