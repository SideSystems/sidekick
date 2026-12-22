import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { BadgeCheck } from "@/components/animate-ui/icons/badge-check";
import { openExternal } from "@/lib/open";
import { SOCIAL_NAMES, SocialIcon } from "@/components/SocialIcon";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import type { ChannelAbout as About } from "@/kick/unofficial/webChannel";
import { useWebChannel } from "./useWebChannel";
import { t } from "@/i18n";

/**
 * The "About" card under the stream: banner, bio, socials and stream details. `plain` is just the text, for the offline page, which
 * shows the picture and the followers at its top.
 */
export function ChannelAbout({ slug, name, plain = false }: { slug: string; name: string; plain?: boolean }) {
  const about = useWebChannel(slug).data?.about;
  if (!about || !hasContent(about)) return null;
  const { bio, verified, socials, language, tags, mature } = about;
  const followers = plain ? null : about.followers;
  const bannerUrl = plain ? null : about.bannerUrl;
  if (plain && !bio && socials.length === 0) return null;
  const details = language !== null || tags.length > 0 || mature;

  return (
    <section
      aria-label={t("About {name}", { name: name })}
      className={cn(
        "motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]",
        !plain && "overflow-hidden rounded-2xl bg-graphite ring-1 ring-white/[0.05]",
      )}
    >
      {bannerUrl && (
        <div className="relative h-28 overflow-hidden">
          <img src={bannerUrl} alt="" className="size-full object-cover opacity-60" draggable={false} />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent to-graphite" />
        </div>
      )}
      <div className={bannerUrl ? "-mt-8 px-5 pb-5" : plain ? undefined : "p-5"}>
        <div className="relative flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="flex items-center gap-1.5 font-display text-base font-semibold tracking-[-0.01em]">
            {t("About {name}", { name })}
            {verified && <BadgeCheck animateOnHover animateOnTap className="size-4 text-signal" aria-label={t("Verified")} />}
          </h2>
          {followers !== null && (
            <span className="text-xs text-mist" title={t("{v1} followers", { v1: followers.toLocaleString() })}>
              <span className="font-mono tabular text-paper">{formatViewers(followers)}</span> {t("followers")}
            </span>
          )}
        </div>

        {bio && (
          <p className="mt-3 max-w-[72ch] text-[0.8125rem] leading-relaxed whitespace-pre-line text-mist" data-selectable>
            {bio}
          </p>
        )}

        {socials.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {socials.map((social) => (
              <li key={social.platform}>
                <button
                  type="button"
                  onClick={() => void openExternal(social.url)}
                  title={`${SOCIAL_NAMES[social.platform]} — ${social.url}`}
                  className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs ${KEY_BASE} ${KEY_NEUTRAL}`}
                >
                  <SocialIcon platform={social.platform} className="size-3.5 shrink-0" />
                  <span className="max-w-48 truncate">{social.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {details && (
          <dl className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-seam pt-4 text-xs">
            {language && (
              <div className="flex items-center gap-2">
                <dt className="text-fog">{t("Language")}</dt>
                <dd className="text-paper">{language}</dd>
              </div>
            )}
            {tags.length > 0 && (
              <div className="flex min-w-0 items-center gap-2">
                <dt className="text-fog">{t("Tags")}</dt>
                <dd className="flex flex-wrap gap-1">
                  {tags.map((tag) => (
                    <span key={tag} className="rounded-full bg-raised px-2 py-0.5 text-2xs text-mist">
                      {tag}
                    </span>
                  ))}
                </dd>
              </div>
            )}
            {mature && (
              <div>
                <dt className="sr-only">{t("Content")}</dt>
                <dd className="rounded-[4px] bg-alert/15 px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-alert">18+</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </section>
  );
}

function hasContent(about: About): boolean {
  return about.bio !== null || about.followers !== null || about.socials.length > 0 || about.bannerUrl !== null;
}
