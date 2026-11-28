import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  changeGoalPeriod,
  getGoalHistory,
  getGoalPeriods,
} from "../../api/goals.ts";

export function useGoalPeriodsQuery(today: string, from = today) {
  return useQuery({
    queryKey: ["goals", today, "periods", from],
    queryFn: ({ signal }) => getGoalPeriods(from, signal),
    retry: false,
  });
}

export function usePastGoalsQuery(today: string, before: string) {
  return useInfiniteQuery({
    queryKey: ["goals", today, "past", before],
    queryFn: ({ pageParam, signal }) => getGoalHistory(pageParam, signal),
    initialPageParam: before,
    getNextPageParam: (page) => page.next,
    retry: false,
  });
}

export function useGoalMutation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: changeGoalPeriod,
    onSettled: () => client.invalidateQueries({ queryKey: ["goals"] }),
  });
}
