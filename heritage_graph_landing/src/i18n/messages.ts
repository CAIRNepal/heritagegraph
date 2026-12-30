import type { Area } from "./areas";

import enChat from "./messages/en/chat.json";
import enApiDocs from "./messages/en/apiDocs.json";
import enChrome from "./messages/en/chrome.json";
import enCommon from "./messages/en/common.json";
import enExplore from "./messages/en/explore.json";
import enHome from "./messages/en/home.json";
import enHowItWorks from "./messages/en/howItWorks.json";
import enMisc from "./messages/en/misc.json";
import enRecord from "./messages/en/record.json";
import enRecordSections from "./messages/en/recordSections.json";
import enTree from "./messages/en/tree.json";
import trChat from "./messages/tr/chat.json";
import trApiDocs from "./messages/tr/apiDocs.json";
import trChrome from "./messages/tr/chrome.json";
import trCommon from "./messages/tr/common.json";
import trExplore from "./messages/tr/explore.json";
import trHome from "./messages/tr/home.json";
import trHowItWorks from "./messages/tr/howItWorks.json";
import trMisc from "./messages/tr/misc.json";
import trRecord from "./messages/tr/record.json";
import trRecordSections from "./messages/tr/recordSections.json";
import trTree from "./messages/tr/tree.json";

export type Messages = { [key: string]: string | string[] | Messages };

export const MESSAGES: Record<"en" | "tr", Record<Area, Messages>> = {
  en: {
    common: enCommon,
    chrome: enChrome,
    home: enHome,
    explore: enExplore,
    record: enRecord,
    recordSections: enRecordSections,
    howItWorks: enHowItWorks,
    chat: enChat,
    apiDocs: enApiDocs,
    misc: enMisc,
    tree: enTree,
  },
  tr: {
    common: trCommon,
    chrome: trChrome,
    home: trHome,
    explore: trExplore,
    record: trRecord,
    recordSections: trRecordSections,
    howItWorks: trHowItWorks,
    chat: trChat,
    apiDocs: trApiDocs,
    misc: trMisc,
    tree: trTree,
  },
};
