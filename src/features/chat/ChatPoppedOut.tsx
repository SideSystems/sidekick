import { SquareArrowOutUpRight } from "@/components/animate-ui/icons/square-arrow-out-up-right";
import { Button } from "@/components/Button";
import { closeChatPopout, openChatPopout } from "./chatPopout";
import { t } from "@/i18n";

/** In place of the chat while it is in its own window. */
export function ChatPoppedOut({ slug }: { slug: string }) {
  return (
    <section aria-label={t("Chat")} className="flex h-full flex-col items-center justify-center gap-4 bg-graphite px-6 text-center">
      <SquareArrowOutUpRight animateOnHover animateOnTap className="size-6 text-signal" />
      <div>
        <p className="text-[0.8125rem] font-semibold text-paper">{t("Chat is in its own window")}</p>
        <p className="mt-1 text-xs text-fog">{t("Move it to another screen; it opens there next time.")}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button size="sm" onClick={() => openChatPopout(slug)}>
          {t("Show window")}
        </Button>
        <Button size="sm" variant="primary" onClick={closeChatPopout}>
          {t("Put chat back")}
        </Button>
      </div>
    </section>
  );
}
