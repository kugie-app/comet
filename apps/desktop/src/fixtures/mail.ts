// Sample mail for fixture mode, matching the Paper designs. Names, companies and addresses are
// invented; account addresses use placeholders.
import type { Message, Thread, ThreadKind } from "../lib/types";

/** Fixture clock: Tuesday 8 December 2026, 10:12 local time. */
export const FIXTURE_NOW = new Date(2026, 11, 8, 10, 12).getTime();

const WORK = "you@kugie.app";
const PERSONAL = "you@gmail.com";

const min = 60_000;
const hour = 60 * min;
const day = 24 * hour;

type Seed = {
  account: string;
  id: string;
  from: [string, string];
  subject: string;
  body: string;
  ago: number;
  kind?: ThreadKind;
  unread?: boolean;
  starred?: boolean;
  count?: number;
  participants?: string[];
  html?: string;
  attachments?: { filename: string; mime: string; size: number }[];
  listUnsubscribe?: boolean;
  /** The group or alias it came in on. */
  via?: [string, string];
};

const seeds: Seed[] = [
  {
    account: PERSONAL,
    id: "t-daniel",
    from: ["Daniel Okafor", "daniel@okafor.example"],
    subject: "Lunch Thursday?",
    body: "The place near the station opened again, they kept the old menu. 12:30 works for me if you can step out.",
    ago: 22 * min,
    unread: true,
  },
  {
    account: WORK,
    id: "t-ayu",
    from: ["Ayu Pratiwi", "ayu@lumenlegal.example"],
    subject: "Contract draft for January",
    body: "I left two comments on the payment terms, mostly about the second milestone. Everything else reads well.\n\nCould you confirm whether the January start still holds? If so I'll send the final version to Bima for signature on Friday.\n\nAyu",
    ago: 31 * min,
    unread: true,
    count: 3,
    participants: ["Ayu Pratiwi", "You"],
    html: `<p>Hi both,</p><p>I left two comments on the payment terms, mostly about the second milestone. If we pay 40% on design sign-off instead of 30%, the January cash flow works for us. Bima, the 6th is fine for kickoff.</p><p>Updated draft attached. If this looks right, I'll send it for signatures on Wednesday.</p><p style="color:#8a8f98">Ayu</p><img src="https://lumenlegal.example/logo.png" width="120"><img src="https://lumenlegal.example/linkedin.png" width="16"><img src="https://lumenlegal.example/x.png" width="16"><img src="https://t.lumenlegal.example/o.gif" width="1" height="1">`,
    attachments: [{ filename: "Contract-January-v3.pdf", mime: "application/pdf", size: 219_136 }],
  },
  {
    account: WORK,
    id: "t-offsite",
    from: ["Theo Wibowo", "theo@kugie.example"],
    via: ["Team", "team@kugie.example"],
    subject: "Offsite dates",
    body: "Works for me, let's lock the 14th and book the train.",
    ago: 1 * day + 3 * hour,
    count: 7,
    participants: ["Mira", "Theo"],
    starred: true,
  },
  {
    account: PERSONAL,
    id: "t-rani",
    from: ["Rani Kusuma", "rani@kusuma.example"],
    subject: "Re: Intro to the Bandung team",
    body: "Happy to make the connection, I'll loop in Arif tomorrow morning so you two can find a time.",
    ago: 2 * day + 5 * hour,
    count: 2,
    participants: ["Rani Kusuma", "You"],
  },
];

const stackSeeds: [ThreadKind, string, [string, string][], number][] = [
  [
    "newsletters",
    "Issue",
    [
      ["Weekly Brief", "hello@weeklybrief.example"],
      ["Design Notes", "notes@designnotes.example"],
      ["The Margin", "letters@themargin.example"],
      ["Stratechery", "email@stratechery.example"],
      ["Platformer", "news@platformer.example"],
    ],
    18,
  ],
  [
    "notifications",
    "Notification",
    [
      ["GitHub", "notifications@github.example"],
      ["Vercel", "notifications@vercel.example"],
      ["Google Calendar", "calendar-notification@google.example"],
      ["Stripe", "notifications@stripe.example"],
    ],
    42,
  ],
  [
    "receipts",
    "Receipt",
    [
      ["Grab", "receipts@grab.example"],
      ["Tokopedia", "noreply@tokopedia.example"],
      ["Apple", "no_reply@apple.example"],
    ],
    3,
  ],
  [
    "updates",
    "Update",
    [
      ["Uniqlo", "news@uniqlo.example"],
      ["Traveloka", "info@traveloka.example"],
      ["Spotify", "no-reply@spotify.example"],
      ["Figma Config", "config@figma.example"],
    ],
    13,
  ],
];

const notificationSubjects: Record<string, [string, string][]> = {
  GitHub: [
    ["[kugie-app/comet] PR #1 Scaffold Tauri + React app shell and CI", "All checks have passed"],
    ["[kugie-app/comet] Issue #2: Account chip jitters on key repeat", "Holding J makes the label flicker between accounts"],
    ["[kugie-app/orbit] Dependabot: bump vite to 8.0.3", "Merged into main"],
  ],
  Vercel: [
    ["Deployment ready: kugie-site", "Production is live at kugie.app/tools"],
    ["Build failed: orbit-admin preview", "Type error in settings/page.tsx"],
  ],
  "Google Calendar": [["Accepted: Comet design review", "Wed 10 Dec, 14:00–14:30 (WIB)"]],
  Stripe: [["Payout of $1,240.00 is on its way", "Expected to arrive on 10 December"]],
};

for (const [kind, noun, senders, total] of stackSeeds) {
  for (let i = 0; i < total; i++) {
    const [name, email] = senders[i % senders.length]!;
    const list = kind === "notifications" ? notificationSubjects[name] : undefined;
    const gh = list ? list[Math.floor(i / senders.length) % list.length]! : null;
    seeds.push({
      account: i % 3 === 2 ? PERSONAL : WORK,
      id: `t-${kind}-${i}`,
      from: [name, email],
      subject: gh ? gh[0]! : `${name}: ${noun.toLowerCase()} ${total - i}`,
      body: gh ? gh[1]! : `${noun} from ${name}. This is sample content for fixture mode.`,
      ago: (i + 1) * 3 * hour + i * 7 * min,
      kind,
      unread: i % 4 === 0,
      listUnsubscribe: kind === "newsletters" || kind === "updates" || name === "GitHub" || name === "Vercel",
    });
  }
}

export function buildFixtureMail(now: number): { threads: Thread[]; messages: Message[] } {
  const threads: Thread[] = [];
  const messages: Message[] = [];
  for (const s of seeds) {
    const count = s.count ?? 1;
    const last = now - s.ago;
    for (let i = 0; i < count; i++) {
      const isLast = i === count - 1;
      const mine = !isLast && i % 2 === 1;
      const from = mine ? { name: "You", email: s.account } : { name: s.from[0], email: s.from[1] };
      const labels = ["INBOX", ...(isLast && s.unread ? ["UNREAD"] : []), ...(s.starred ? ["STARRED"] : [])];
      messages.push({
        accountId: s.account,
        id: `${s.id}-m${i}`,
        threadId: s.id,
        internalDate: last - (count - 1 - i) * 5 * hour,
        from,
        to: [mine ? { name: s.from[0], email: s.from[1] } : { name: "You", email: s.account }],
        cc: [],
        replyTo: null,
        subject: i === 0 ? s.subject : `Re: ${s.subject}`,
        snippet: isLast ? s.body.split("\n")[0]! : "Attached is v2 with the milestone split we discussed.",
        bodyText: isLast ? s.body : "Attached is v2 with the milestone split we discussed. Let me know about the payment terms.",
        bodyHtml:
          isLast && s.html
            ? s.html
            : s.kind === "newsletters"
            ? `<div style="font-family:Georgia,serif;max-width:560px"><h1>${s.subject}</h1><img src="https://images.example/banner.png" width="560"><p>${s.body}</p><img src="https://track.example/pixel.gif" width="1" height="1"></div>`
            : null,
        labels,
        listUnsubscribe: s.listUnsubscribe ? `<https://${s.from[1].split("@")[1]}/unsubscribe>` : null,
        listUnsubscribePost: !!s.listUnsubscribe,
        precedence: s.kind && s.kind !== "person" ? "bulk" : null,
        messageIdHeader: `<${s.id}-m${i}@fixture.example>`,
        referencesHeader: null,
        via: s.via ? { name: s.via[0], email: s.via[1] } : null,
        attachments: isLast
          ? (s.attachments ?? []).map((a, index) => ({ ...a, index, contentId: null, inline: false }))
          : [],
      });
    }
    threads.push({
      accountId: s.account,
      id: s.id,
      subject: s.subject,
      snippet: s.body.split("\n")[0]!,
      lastDate: last,
      messageCount: count,
      participants: s.participants ?? [s.from[0]],
      lastFromEmail: s.from[1],
      lastFromName: s.from[0],
      unread: !!s.unread,
      starred: !!s.starred,
      inInbox: true,
      category: s.kind && s.kind !== "person" ? "updates" : "personal",
      kind: s.kind ?? "person",
      kindSource: "rules",
      unsubscribeId: s.listUnsubscribe ? `${s.id}-m${count - 1}` : null,
      via: s.via ? { name: s.via[0], email: s.via[1] } : null,
    });
  }
  return { threads, messages };
}
