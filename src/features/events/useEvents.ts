import { useQuery } from "@tanstack/react-query";
import { browseEvents } from "@/kick/unofficial/events";

const REFRESH_MS = 60_000;

/** The event lists, shared between Home's shelf and the Events page without pulling EventsPage into the main bundle. */
export function useEvents(list: "live" | "upcoming" | "featured") {
  return useQuery({ queryKey: ["events", list], queryFn: () => browseEvents(list), staleTime: 30_000, refetchInterval: REFRESH_MS });
}
