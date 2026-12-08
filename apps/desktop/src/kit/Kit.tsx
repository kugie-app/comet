import {
  AccountChip,
  AiButton,
  AttachmentChip,
  Avatar,
  BlockedImagesNotice,
  Button,
  ChecklistStep,
  CollapsedMessage,
  ComposerField,
  ConversationRow,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Field,
  GroupLabel,
  Icon,
  IconButton,
  Input,
  Kbd,
  MessageHeader,
  RecipientToken,
  ReplyBar,
  RowList,
  SearchTrigger,
  SendButton,
  SenderGroupHeader,
  StackMailRow,
  StackRow,
  Stepper,
  Switch,
  ViewTab,
  toast,
} from "@comet/ui";
import { useState } from "react";
import type { ReactNode } from "react";

// Mirrors the Paper "Components" artboard on page 00 System, section by section.
// Open with #/kit in fixture mode to compare against Paper.
const work = { id: "w", name: "Work", domain: "kugie.app", color: "var(--color-account-1)" };
const personal = { id: "p", name: "Personal", domain: "gmail.com", color: "var(--color-account-2)" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6">
      <div className="text-meta text-ink-faint">{title}</div>
      {children}
    </section>
  );
}

export function Kit() {
  const [current, setCurrent] = useState(work);
  const [on, setOn] = useState(true);
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-[960px] flex-col gap-10 p-12">
        <div className="flex flex-col gap-2">
          <h1 className="text-display font-medium text-ink">Comet components</h1>
          <p className="text-body text-ink-soft">
            Every screen is built from these. Names match the Paper layers:{" "}
            <span className="font-mono text-ui text-ink-2">Component/&lt;Name&gt; · &lt;state&gt;</span>
          </p>
        </div>

        <Section title="Buttons">
          <div className="flex items-center gap-3">
            <Button>Connect Gmail</Button>
            <Button variant="secondary">Skip for now</Button>
            <Button variant="ghost">Load images</Button>
            <Button variant="danger">Disconnect</Button>
            <Switch checked={on} onCheckedChange={setOn} aria-label="AI" />
          </div>
        </Section>

        <Section title="Keycaps and icon buttons">
          <div className="flex items-center gap-3">
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
            <span className="h-4 w-px bg-line-strong" />
            <IconButton label="Mail">
              <Icon name="mail" />
            </IconButton>
            <IconButton label="Star" active>
              <Icon name="star" />
            </IconButton>
            <IconButton label="Trash">
              <Icon name="trash" />
            </IconButton>
          </div>
        </Section>

        <Section title="Conversation row — unread, read, selected">
          <RowList className="w-[760px]">
            <ConversationRow
              unread
              sender="Ayu Pratiwi"
              subject="Contract draft for January"
              snippet="I left two comments on the payment terms, mostly about the second milestone"
              time="9:41"
            />
            <ConversationRow
              sender="Mira, Theo"
              count={4}
              subject="Offsite dates"
              snippet="Works for me, let's lock the 14th and book the train"
              time="Mon"
            />
            <ConversationRow
              unread
              selected
              sender="Daniel Okafor"
              subject="Lunch Thursday?"
              snippet="The place near the station opened again, they kept the old menu"
              time="Sun"
            />
          </RowList>
        </Section>

        <Section title="Stack row — rest and selected">
          <RowList className="w-[760px]">
            <StackRow kind="newsletters" senders="Weekly Brief, Design Notes, The Margin and 14 more" count={18} />
            <StackRow kind="notifications" senders="GitHub, Vercel, Google Calendar, Stripe and 9 more" count={13} selected />
            <StackRow kind="receipts" senders="Grab, Tokopedia, Apple" count={3} />
          </RowList>
        </Section>

        <Section title="Navigation — view tabs, search trigger, avatar">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-0.5">
              <ViewTab label="Inbox" count={4} active />
              <ViewTab label="Starred" />
            </div>
            <SearchTrigger />
            <Avatar initials="AP" size={24} color="linear-gradient(135deg, #8a8f98, #3a3d42)" />
          </div>
        </Section>

        <Section title="Group label, menu item, toast">
          <div className="flex items-start gap-8">
            <GroupLabel label="Stacks" count={3} className="w-[200px] pt-0 pl-[30px]" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">Open menu</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-[320px]">
                <DropdownMenuItem>
                  <Icon name="archive" />
                  Archive conversation
                  <DropdownMenuShortcut>E</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <Icon name="star" />
                  Star
                  <DropdownMenuShortcut>S</DropdownMenuShortcut>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="secondary"
              onClick={() => toast("Archived 42 notifications", { action: { label: "Undo  Z", onClick: () => {} } })}
            >
              Show toast
            </Button>
          </div>
        </Section>

        <Section title="Account chip — all, following, pinned">
          <div className="flex items-center gap-5">
            <AccountChip accounts={[work, personal]} current={current} onClick={() => setCurrent(current === work ? personal : work)} />
            <AccountChip accounts={[work, personal]} current={work} pinned={personal} />
            <AccountChip accounts={[work, personal]} current={null} />
          </div>
        </Section>

        <Section title="Inside an open stack, mail is grouped by sender">
          <RowList className="w-[760px]">
            <SenderGroupHeader
              name="GitHub"
              address="notifications@github.com"
              count={18}
              mark="G"
              actions={[
                { label: "Archive 18", onClick: () => {} },
                { label: "Unsubscribe", onClick: () => {} },
              ]}
            />
            <StackMailRow unread subject="[kugie-app/comet] PR #1 Scaffold" snippet="All checks have passed" time="10:14" />
            <StackMailRow subject="[kugie-app/orbit] Dependabot: bump vite" snippet="Merged into main" time="Mon" />
          </RowList>
        </Section>

        <Section title="Thread — collapsed message, header, blocked images, attachment, reply">
          <div className="flex w-reader flex-col gap-3">
            <CollapsedMessage from="You" initials="S" snippet="Attached is v2 with the milestone split we discussed." time="Fri, 16:20" />
            <MessageHeader
              name="Ayu Pratiwi"
              address="ayu@lumenlegal.id"
              to="to you, Bima Santoso"
              time="Today, 9:41"
              initials="AP"
              color="#6b5a7a"
            />
            <BlockedImagesNotice count={3} onLoad={() => {}} onAlways={() => {}} />
            <AttachmentChip name="Contract-January-v3.pdf" size="214 KB" type="PDF" />
            <ReplyBar to="Ayu" fromAccount="Work" />
          </div>
        </Section>

        <Section title="Composer — field row, recipient token, send button">
          <div className="flex w-[640px] flex-col gap-3">
            <ComposerField label="To" trailing={<span className="text-meta text-ink-faint">Cc Bcc</span>}>
              <RecipientToken name="Ayu Pratiwi" initials="AP" color="#6b5a7a" onRemove={() => {}} />
            </ComposerField>
            <div className="flex items-center gap-3">
              <SendButton />
              <AiButton />
            </div>
          </div>
        </Section>

        <Section title="Forms — input, stepper, checklist step">
          <div className="flex items-start gap-8">
            <div className="flex w-[380px] flex-col gap-4">
              <Field label="Client ID">
                <Input className="font-mono" defaultValue="4821…9q3e.apps.googleusercontent.com" />
              </Field>
              <Field label="Client secret" hint="Stored in your macOS Keychain. Never leaves this Mac.">
                <Input className="font-mono" type="password" defaultValue="GOCSPX-placeholder" />
              </Field>
            </div>
            <div className="flex w-[360px] flex-col gap-5">
              <Stepper step={2} total={4} />
              <ChecklistStep n={1} state="done" title="Create a Google Cloud project" detail="Any name works. We suggest “Comet”." />
              <ChecklistStep
                n={3}
                state="current"
                title="Add yourself as a test user"
                detail="OAuth consent screen → Test users → Add each address."
              />
            </div>
          </div>
        </Section>
      </div>
    </div>
  );
}
