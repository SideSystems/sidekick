import { useEffect, useRef } from "react";
import { Button } from "@/components/Button";
import { useSession } from "@/features/auth/session";
import { useLiveChat } from "@/features/chat/liveChat";
import { sendTestNotification } from "@/features/notifications/notifications";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { toChatEvent } from "@/kick/unofficial/chatPayloads";
import { Section } from "./controls";
import { t } from "@/i18n";
import { osName, platform } from "@/lib/platform";

interface ChatTest {
  id: string;
  title: string;
  hint: string;
  /** The event as Kick sends it: its name and payload. Nothing is sent to Kick, and nothing is charged. */
  event(me: string): [name: string, payload: unknown];
}

const unique = () => `test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

/** Made-up events, put through the same path as Kick's own, so a card in chat looks and behaves as the real one does. */
export const CHAT_TESTS: ChatTest[] = [
  {
    id: "sub",
    get title() {
      return t("New subscription");
    },
    get hint() {
      return t("Someone subscribes, with a message");
    },
    event: (me) => ["App\\Events\\SubscriptionEvent", { username: me, months: 1, custom_message: t("Just subscribed, hi chat!") }],
  },
  {
    id: "resub",
    title: "Resubscription",
    hint: "A resub for 12 months, with the subscriber's message",
    event: (me) => [
      "App\\Events\\ChatMessageEvent",
      {
        id: unique(),
        type: "celebration",
        content: "A year already, time flies!",
        created_at: new Date().toISOString(),
        sender: { id: 0, username: me, identity: { color: "#53fc18", badges: [] } },
        metadata: { celebration: { type: "subscription_renewed", total_months: 12 } },
      },
    ],
  },
  {
    id: "resub-long",
    title: "Resubscription, 36 months",
    hint: "A long-time subscriber: amber ring and the biggest resub confetti",
    event: (me) => [
      "App\\Events\\ChatMessageEvent",
      {
        id: unique(),
        type: "celebration",
        content: t("Three years and counting"),
        created_at: new Date().toISOString(),
        sender: { id: 0, username: me, identity: { color: "#53fc18", badges: [] } },
        metadata: { celebration: { type: "subscription_renewed", total_months: 36 } },
      },
    ],
  },
  {
    id: "gift",
    get title() {
      return t("Gifted subscription");
    },
    get hint() {
      return t("One sub gifted to a viewer");
    },
    event: (me) => [
      "GiftedSubscriptionsEvent",
      {
        gifter_username: me,
        gifted_usernames: ["LuckyViewer"],
        gifted_total: 1,
        gifter_total: 12,
        ui_metadata: { showHeaderMessage: true },
      },
    ],
  },
  {
    id: "gift-community",
    get title() {
      return t("Gifted subscriptions to the community");
    },
    get hint() {
      return t("Five subs gifted at once: the card and a line for each");
    },
    event: (me) => [
      "GiftedSubscriptionsEvent",
      {
        gifter_username: me,
        gifted_usernames: ["Nova", "Pixel", "Maple", "Orbit", "Juniper"],
        gifted_total: 5,
        gifter_total: 57,
        ui_metadata: { showHeaderMessage: true },
      },
    ],
  },
  {
    id: "gift-big",
    get title() {
      return t("Gifted subscriptions, 50 at once");
    },
    hint: "A big gift: the count rises to 50, with the most confetti and recipients as chips",
    event: (me) => [
      "GiftedSubscriptionsEvent",
      {
        gifter_username: me,
        gifted_usernames: Array.from({ length: 50 }, (_, i) => `Viewer${i + 1}`),
        gifted_total: 50,
        gifter_total: 250,
        ui_metadata: { showHeaderMessage: true },
      },
    ],
  },
  {
    id: "kicks-big",
    get title() {
      return t("Kicks gift, 5,000 KICKs");
    },
    hint: "A huge gift: the most confetti, in the gift's colour (needs Kicks gifts in chat on)",
    event: (me) => [
      "KicksGifted",
      {
        message: "A very big test gift, nothing was sent",
        sender: { id: 0, username: me, username_color: "#53fc18" },
        gift: { gift_id: "flex", name: "Flex", amount: 5000 },
        gift_transaction_id: unique(),
      },
    ],
  },
  {
    id: "kicks",
    get title() {
      return t("Kicks gift");
    },
    hint: "A gift of 100 KICKs, with a message (needs Kicks gifts in chat on)",
    event: (me) => [
      "KicksGifted",
      {
        message: t("This is a test gift, nothing was sent"),
        sender: { id: 0, username: me, username_color: "#53fc18" },
        gift: { gift_id: "full_send", name: t("Full Send"), amount: 100 },
        gift_transaction_id: unique(),
      },
    ],
  },
  {
    id: "reward",
    get title() {
      return t("Channel points reward");
    },
    hint: "A viewer redeems a reward with their own input",
    event: (me) => [
      "RewardRedeemedEvent",
      {
        id: unique(),
        reward_title: t("Song request"),
        username: me,
        user_id: 0,
        user_input: t("Play something nice"),
        reward_background_color: "#F8E0A4",
      },
    ],
  },
  {
    id: "raid",
    title: "Raid",
    get hint() {
      return t("Another channel raids in with 1,234 viewers: the card with its count-up and confetti");
    },
    event: () => ["App\\Events\\StreamHostedEvent", { user: { id: 0, username: "SideKick" }, message: { numberOfViewers: 1234 } }],
  },
];

const STAGGER_MS = 900;

/** Settings → Test events: every kind of notice the app shows, to see them at once without waiting for a stream to produce them. */
export function TestEventsSections() {
  const buffer = useLiveChat((s) => s.buffer);
  const me = useSession((s) => s.user?.name ?? "SideKick");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const show = (test: ChatTest) => {
    const [name, payload] = test.event(me);
    const event = toChatEvent(name, payload);
    if (event) buffer?.push(event);
  };
  const showAll = () => {
    timers.current.forEach(clearTimeout);
    timers.current = CHAT_TESTS.map((test, i) => setTimeout(() => show(test), i * STAGGER_MS));
  };

  return (
    <>
      <Section title={t("In chat")}>
        <p className="text-xs text-fog">
          {buffer
            ? t(
                "Puts a made-up event into the chat you have open, in the event style you chose (Settings → Chat). Nothing is sent to Kick and nothing is charged.",
              )
            : t("Open a channel's chat to try these.")}
        </p>
        <ul className="flex flex-col gap-3">
          {CHAT_TESTS.map((test) => (
            <li key={test.id} className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
              <span className="flex min-w-0 flex-col gap-0.5">
                {test.title}
                <span className="text-2xs text-fog">{t(test.hint)}</span>
              </span>
              <Button size="sm" disabled={!buffer} onClick={() => show(test)}>
                {t("Show")}
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button size="sm" variant="primary" disabled={!buffer} onClick={showAll}>
            {t("Show all, one after another")}
          </Button>
        </div>
      </Section>
      <Section title={t("Notifications")}>
        <TestGoLive />
      </Section>
    </>
  );
}

/** A picture that cannot be decoded: it fails to load at once, without asking any server. */
const BROKEN_PICTURE = "data:image/png;base64,x";
/** A drawn avatar, for when no stream is live to borrow one from. */
const SAMPLE_AVATAR = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#1d8a5b"/><circle cx="20" cy="16" r="7" fill="#eef1ef"/><path d="M6 40q14-22 28 0z" fill="#eef1ef"/></svg>',
)}`;

/** What the alert's picture does: loads, fails (the avatar stands in), or fails with no avatar either (a radio mark stands in). */
type Picture = "loads" | "fails" | "fails-bare";

/** Sends a go-live notification for a channel that's live now (or a placeholder), in-app and as a native notification. */
function TestGoLive() {
  const { snapshot } = useLiveFollows();
  const send = (picture: Picture) => {
    const live = [...snapshot.streams.values()];
    const stream = live[Math.floor(Math.random() * live.length)];
    if (picture === "loads") {
      sendTestNotification(
        stream && {
          slug: stream.slug,
          username: stream.username,
          title: stream.title,
          avatarUrl: stream.avatarUrl,
          thumbnailUrl: stream.thumbnailUrl,
        },
      );
      return;
    }
    sendTestNotification({
      slug: stream?.slug ?? "sidekick",
      username: stream?.username ?? "SideKick",
      title: stream?.title ?? t("This is what a go-live notification looks like."),
      avatarUrl: picture === "fails" ? (stream?.avatarUrl ?? SAMPLE_AVATAR) : null,
      thumbnailUrl: BROKEN_PICTURE,
    });
  };
  const rows: Array<{ picture: Picture; title: string; hint: string }> = [
    {
      picture: "loads",
      title: "Go-live alert",
      hint:
        platform === "windows"
          ? t("Shows the alert in the app and in Windows, with the sound you chose")
          : t("Shows the alert in the app and in {os}, with the sound you chose", { os: osName() }),
    },
    {
      picture: "fails",
      title: "Go-live alert, picture fails to load",
      hint: t("The streamer's avatar stands in for the stream's picture"),
    },
    {
      picture: "fails-bare",
      title: "Go-live alert, no picture at all",
      hint: t("The picture fails and there is no avatar: a radio mark stands in"),
    },
  ];
  return (
    <div className="flex flex-col gap-3">
      {rows.map(({ picture, title, hint }) => (
        <div key={picture} className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
          <span className="flex min-w-0 flex-col gap-0.5">
            {t(title)}
            <span className="text-2xs text-fog">{t(hint)}</span>
          </span>
          <Button size="sm" onClick={() => send(picture)}>
            {t("Send test")}
          </Button>
        </div>
      ))}
    </div>
  );
}
