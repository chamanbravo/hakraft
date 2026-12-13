import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { api, ApiRequestError } from './client';
import type {
  AvailabilityRow,
  BookingView,
  CreateBookingRequest,
  TicketTier,
} from './types';

export const queryKeys = {
  tickets: ['tickets'] as const,
  availability: ['tickets', 'availability'] as const,
};

export function useTickets(): UseQueryResult<TicketTier[], ApiRequestError> {
  return useQuery({
    queryKey: queryKeys.tickets,
    queryFn: api.listTickets,
    staleTime: 5 * 60_000,
  });
}

export function useAvailability(): UseQueryResult<AvailabilityRow[], ApiRequestError> {
  return useQuery({
    queryKey: queryKeys.availability,
    queryFn: api.listAvailability,
    staleTime: 10_000,
    refetchOnWindowFocus: true,
  });
}

export function useCreateBooking(): UseMutationResult<
  BookingView,
  ApiRequestError,
  CreateBookingRequest
> {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: api.createBooking,
    // Availability may have changed either way — refresh after every attempt.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.availability });
    },
  });
}
