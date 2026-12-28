import { texts as app } from "./cs/app";
import { texts as auth } from "./cs/auth";
import { texts as badges } from "./cs/badges";
import { texts as bigpicture } from "./cs/bigpicture";
import { texts as categories } from "./cs/categories";
import { texts as channel } from "./cs/channel";
import { texts as chat } from "./cs/chat";
import { texts as clips } from "./cs/clips";
import { texts as diagnostics } from "./cs/diagnostics";
import { texts as emotes } from "./cs/emotes";
import { texts as events } from "./cs/events";
import { texts as following } from "./cs/following";
import { texts as guides } from "./cs/guides";
import { texts as home } from "./cs/home";
import { texts as integrations } from "./cs/integrations";
import { texts as kick } from "./cs/kick";
import { texts as library } from "./cs/library";
import { texts as moddash } from "./cs/moddash";
import { texts as multistream } from "./cs/multistream";
import { texts as notifications } from "./cs/notifications";
import { texts as onboarding } from "./cs/onboarding";
import { texts as partners } from "./cs/partners";
import { texts as player } from "./cs/player";
import { texts as reels } from "./cs/reels";
import { texts as rewards } from "./cs/rewards";
import { texts as search } from "./cs/search";
import { texts as settings } from "./cs/settings";
import { texts as shared } from "./cs/shared";
import { texts as sidechat } from "./cs/sidechat";
import { texts as sidepicker } from "./cs/sidepicker";
import { texts as statusTexts } from "./cs/status";
import { texts as supporters } from "./cs/supporters";
import { texts as updates } from "./cs/updates";
import { texts as windowTexts } from "./cs/window";
import { texts as wizard } from "./cs/wizard";
import { texts as wrapped } from "./cs/wrapped";

/**
 * Each file holds the texts of the folder in `src/features` it is named after. `shared` has the texts of more than one feature, `kick` those
 * of `src/kick` and `src/platforms`, `app` those of the rest of `src`. A text is in one file only.
 */
export const csFiles = {
  app,
  auth,
  badges,
  bigpicture,
  categories,
  channel,
  chat,
  clips,
  diagnostics,
  emotes,
  events,
  following,
  guides,
  home,
  integrations,
  kick,
  library,
  moddash,
  multistream,
  notifications,
  onboarding,
  partners,
  player,
  reels,
  rewards,
  search,
  settings,
  shared,
  sidechat,
  sidepicker,
  status: statusTexts,
  supporters,
  updates,
  window: windowTexts,
  wizard,
  wrapped,
} satisfies Record<string, Readonly<Record<string, string>>>;

/**
 * Czech: English text on the left, Czech on the right. See `index.ts`. A headline built from pieces (the middle one is the coloured word) has
 * an entry for each piece, spaces included.
 */
export const cs: Readonly<Record<string, string>> = Object.assign({}, ...Object.values(csFiles));
