import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { t } from "@/i18n";
import { channelHref } from "@/lib/channelKey";

/**
 * The top of a recording or clip in Big Picture: whose it is, and its title. The face and name are the way to the channel (the second
 * Up from the picture lands here). With no `slug` the face and name are a button instead, for a clip that is open over its channel.
 */
export function PlayerTopBar({
  slug,
  name,
  avatarUrl,
  title,
  onOpen,
}: {
  slug?: string;
  name: string;
  avatarUrl: string | null;
  title: string;
  onOpen?: () => void;
}) {
  const face = (
    <>
      <Avatar src={avatarUrl} name={name} size={60} className="bp-face" />
      <span className="max-w-[28rem] truncate font-display text-3xl font-bold tracking-[-0.02em] text-paper">{name}</span>
    </>
  );
  const classes = "pointer-events-auto flex shrink-0 items-center gap-4 rounded-2xl pr-5";
  return (
    <>
      {slug ? (
        <Link href={channelHref(slug)} data-bp-round className={classes}>
          {face}
        </Link>
      ) : (
        <button type="button" onClick={onOpen} data-bp-round className={classes}>
          {face}
        </button>
      )}
      <p className="min-w-0 flex-1 truncate pt-3 text-xl text-paper/90">{t(title)}</p>
    </>
  );
}
