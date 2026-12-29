import type { ReactElement } from "react";
import { Avatar } from "@/components/Avatar";
import { cardNameCss, SupporterAvatar, SupporterCard, SupporterFacts } from "./SupporterCard";
import { SupporterHeart } from "./SupporterHeart";
import type { Supporter } from "./supporters";

/** The top of a user card, as others will see it, with the person's own background even before it is approved. `scale` shrinks it as a whole; a frame reaches up to 70 px (times `scale`) past its sides. */
export function CardPreview(props: { supporter: Supporter; name: string; avatarUrl: string | null; scale: number }): ReactElement {
  const { supporter, name, avatarUrl, scale } = props;
  return (
    <div className="relative isolate flex w-[380px] flex-col" style={{ zoom: scale }}>
      <SupporterCard supporter={supporter} mine>
        <div className="flex flex-1 flex-col justify-end pt-14 pb-5">
          <div className="pl-6">
            <SupporterAvatar supporter={supporter}>
              <Avatar src={avatarUrl} name={name} size={72} className="block ring-0" />
            </SupporterAvatar>
          </div>
          <p className="mt-3 flex items-center gap-1.5 px-4 text-lg font-bold tracking-tight">
            <span className="min-w-0 truncate" style={cardNameCss(supporter.look) ?? { color: "var(--color-paper)" }}>
              {name}
            </span>
            {supporter.look.heart && (
              <SupporterHeart tier={supporter.tier} palette={supporter.look.palette} className="size-[18px] shrink-0" />
            )}
          </p>
          <SupporterFacts supporter={supporter} />
        </div>
      </SupporterCard>
    </div>
  );
}
