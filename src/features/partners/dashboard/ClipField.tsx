/** Which clip a Clip block shows: the most watched one of the week, or one the partner picks or pastes. */
import { useState } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { usePartnerClips } from "../layout/blocks/Videos";
import { Shot } from "../layout/blocks/live";
import { clipIdOf } from "../layout/links";
import { Field, INPUT } from "./fields";

const OFFERED = 12;

export function ClipField({ slug, clip, onChange }: { slug: string; clip: string | undefined; onChange(clip: string | undefined): void }) {
  /** What is being written; otherwise the field shows the clip that is chosen. */
  const [typed, setTyped] = useState<string | null>(null);
  const link = typed ?? clip ?? "";
  const choose = (id: string | undefined) => {
    setTyped(null);
    onChange(id);
  };
  const { data } = usePartnerClips(slug, "newest");
  const row = (on: boolean) =>
    cn(
      "flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left text-xs transition-colors duration-150",
      on ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover hover:text-paper",
    );
  const bad = link !== "" && !clipIdOf(link);
  return (
    <>
      <div className="flex flex-col gap-1">
        <button type="button" aria-pressed={!clip} onClick={() => choose(undefined)} className={cn(row(!clip), "min-h-9 px-3")}>
          {t("Most watched this week")}
        </button>
        {data?.slice(0, OFFERED).map((c) => (
          <button key={c.id} type="button" aria-pressed={clip === c.id} onClick={() => choose(c.id)} className={row(clip === c.id)}>
            <Shot srcs={[c.thumbnailUrl]} className="h-9 w-16 rounded-lg" />
            <span className="line-clamp-2 min-w-0 flex-1">{c.title}</span>
          </button>
        ))}
      </div>
      <Field
        label={t("Or a link to your clip")}
        hint={t("Only a clip from this channel is shown.")}
        error={bad ? t("This is not a link to a Kick clip") : undefined}
      >
        <input
          value={link}
          maxLength={300}
          placeholder={`https://kick.com/${slug}/clips/`}
          onChange={(e) => {
            setTyped(e.target.value);
            const found = clipIdOf(e.target.value);
            if (found) onChange(found);
          }}
          className={INPUT}
        />
      </Field>
    </>
  );
}
