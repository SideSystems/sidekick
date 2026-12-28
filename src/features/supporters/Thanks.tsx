import type { ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Section } from "@/features/settings/controls";
import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { knownLook, lookNameCss, type Tier } from "./looks";
import { SupporterHeart } from "./SupporterHeart";

const ThanksSchema = z.object({
  total: z.number(),
  people: z.array(z.object({ name: z.string(), tier: z.number().int().min(0).max(4), palette: z.string(), nameStyle: z.string() })),
});

/** The people who agreed to be named, on the About page. Nothing while there is nobody to show. */
export function Thanks(): ReactElement | null {
  const { data } = useQuery({
    queryKey: ["supporters-thanks"],
    queryFn: async () => ThanksSchema.parse(await call<unknown>("supporters_thanks")),
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!data || data.people.length === 0) return null;
  const more = data.total - data.people.length;
  return (
    <Section title="They support SideKick">
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[0.8125rem]">
        {data.people.map(({ name, tier, palette, nameStyle }) => {
          const look = knownLook({ palette, name: nameStyle });
          return (
            <li key={name} className="flex max-w-full items-center gap-1.5">
              <SupporterHeart tier={tier as Tier} palette={look.palette} className="size-4 shrink-0" />
              <span className="truncate font-semibold" style={lookNameCss(look) ?? undefined}>
                {name}
              </span>
            </li>
          );
        })}
        {more > 0 && <li className="text-fog">{t("and {count} more", { count: more })}</li>}
      </ul>
    </Section>
  );
}
