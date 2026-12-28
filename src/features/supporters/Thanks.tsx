import type { ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useSession } from "@/features/auth/session";
import { Section } from "@/features/settings/controls";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { DEFAULT_LOOK, knownLook, lookNameCss, tierFor, type Tier } from "./looks";
import { useMySupport, type MySupport } from "./mySupport";
import { SupporterHeart } from "./SupporterHeart";

const ThanksSchema = z.object({
  total: z.number(),
  people: z.array(z.object({ name: z.string(), tier: z.number().int().min(0).max(4), palette: z.string(), nameStyle: z.string() })),
});

type ThanksList = z.infer<typeof ThanksSchema>;

/** The list as it will be once the server's copy, some minutes old, knows what I just chose. */
export function withMe({ total, people }: ThanksList, me: MySupport, name: string): ThanksList {
  const had = people.some((p) => p.name === name);
  const wants = me.listed && !me.badgeHidden && me.activeUntil !== null;
  if (had === wants) return { total, people };
  if (had) return { total: total - 1, people: people.filter((p) => p.name !== name) };
  const { palette, name: nameStyle } = me.look ?? DEFAULT_LOOK;
  return { total: total + 1, people: [...people, { name, tier: tierFor(me.totalDays), palette, nameStyle }] };
}

/** The people who agreed to be named; null until the server answers. */
export function useThanks(): ThanksList | null {
  const { data } = useQuery({
    queryKey: ["supporters-thanks"],
    queryFn: async () => ThanksSchema.parse(await call<unknown>("supporters_thanks")),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const { data: me } = useMySupport();
  const name = useSession((s) => s.user?.name);
  if (!data) return null;
  return me && name ? withMe(data, me, name) : data;
}

/** On the About page. */
export function Thanks(): ReactElement | null {
  const thanks = useThanks();
  if (!thanks?.people.length) return null;
  return (
    <Section title="They support SideKick">
      <ThanksNames thanks={thanks} />
    </Section>
  );
}

export function ThanksNames({ thanks: { people, total }, large }: { thanks: ThanksList; large?: boolean }): ReactElement {
  const more = total - people.length;
  return (
    <ul
      className={cn(
        "flex flex-wrap",
        large ? "items-center gap-x-9 gap-y-5 text-[1.375rem] tracking-[-0.01em]" : "gap-x-5 gap-y-2 text-[0.8125rem]",
      )}
    >
      {people.map(({ name, tier, palette, nameStyle }) => {
        const look = knownLook({ palette, name: nameStyle });
        return (
          <li key={name} className={cn("flex max-w-full items-center", large ? "gap-2.5" : "gap-1.5")}>
            <SupporterHeart tier={tier as Tier} palette={look.palette} className={cn("shrink-0", large ? "size-8" : "size-4")} />
            <span className="truncate font-semibold" style={lookNameCss(look) ?? undefined}>
              {name}
            </span>
          </li>
        );
      })}
      {more > 0 && <li className="text-fog">{t("and {count} more", { count: more })}</li>}
    </ul>
  );
}
